import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isAddress,isBase58Bytes} from './market.mjs';
import {orcaEvidence,providerUnits,sol,usdc} from './orca-evidence.mjs';

const decimal=/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;

function normalize(row,hour){
  const a=row?.attributes, usd=a?.volume_in_usd;
  if(row?.type!=='trade' || typeof row.id!=='string' || !row.id.startsWith('solana_') ||
     !isBase58Bytes(a?.tx_hash,64) ||
     !Number.isSafeInteger(a.block_number) || a.block_number<0) return null;
  const time=Date.parse(a.block_timestamp);
  if(!Number.isFinite(time) || time<hour*1000 || time>=(hour+3600)*1000 ||
     ![sol,usdc].includes(a.from_token_address) || ![sol,usdc].includes(a.to_token_address) ||
     a.from_token_address===a.to_token_address || (typeof usd!=='string' && typeof usd!=='number') ||
     !decimal.test(String(usd)) || !Number.isFinite(Number(usd))) return null;
  return {id:row.id,signature:a.tx_hash,slot:a.block_number,time,usd:String(usd),from:a.from_token_address,to:a.to_token_address,
    fromUnits:providerUnits(a.from_token_amount,a.from_token_address),
    toUnits:providerUnits(a.to_token_amount,a.to_token_address)};
}

export async function collectTrades({pool,hour,candle,read,clock=Date.now}){
  const source='/onchain/networks/solana/pools/'+pool+'/trades/range?from='+hour+'&to='+(hour+3599)+'&include_anomalous=true&per_page=300';
  const rows=new Map(),cursors=new Set();
  const started=clock();
  let cursor=null,error=null,pages=0;
  do{
    let page;
    try{page=await read(source+(cursor?'&cursor='+encodeURIComponent(cursor):''));}
    catch{error='CoinGecko could not return the next page.';break;}
    const next=page?.meta?.next_cursor;
    if(!Array.isArray(page?.data) || (next!==null && (typeof next!=='string' || !next.trim()))){
      error='The page or its pagination information was incomplete.';break;
    }
    for(const raw of page.data){
      const trade=normalize(raw,hour);
      if(!trade){error='A trade had invalid identity, time, mint or USD data.';break;}
      const existing=rows.get(trade.id);
      if(existing && JSON.stringify(existing)!==JSON.stringify(trade)){
        error='Two observations disagreed for the same trade ID.';break;
      }
      rows.set(trade.id,trade);
    }
    if(error)break;
    pages++;
    if(next!==null && cursors.has(next)){error='CoinGecko repeated a page cursor.';break;}
    cursors.add(next);cursor=next;
  }while(cursor!==null);
  const trades=[...rows.values()].sort((a,b)=>Number(b.usd)-Number(a.usd) || a.id.localeCompare(b.id));
  const total=trades.reduce((sum,t)=>sum+Number(t.usd),0);
  if(!Number.isFinite(total))error='Reported values exceeded the supported numeric range.';
  const topCount=Math.min(trades.length,10);
  const topValue=trades.slice(0,topCount).reduce((sum,t)=>sum+Number(t.usd),0);
  const summary=error?null:{total,difference:total-candle,topCount,topShare:total?100*(topValue/total):null};
  return {pool,hour,candle,source,pages,started,retrieved:clock(),count:trades.length,complete:!error,error,summary,trades};
}

// Only published edition hours are valid upstream queries. Completed inspections are frozen locally.
export function createTradeDesk({directory,claims,read}){
  const pending=new Map();
  function target(params){
    const id=params.get('id'),version=params.get('v'),pool=params.get('pool'),rawHour=params.get('hour');
    if(!/^[a-f0-9]{64}$/.test(id) || !/^[1-9]\d*$/.test(version) || !isAddress(pool) || !/^\d{1,12}$/.test(rawHour))throw RangeError('Choose a pool and hour from a numbered edition.');
    const record=claims.lookup(id,version);
    const hour=Number(rawHour);
    const value=record?.result.pools.find(p=>p.address===pool)?.hourly?.find(([t])=>t===hour);
    if(!value || !['rose','fell','flat'].includes(record.result.status)) throw RangeError('This pool hour is outside the published comparison.');
    return {file:join(directory,[id,version,pool,hour].join('-')+'.json'),pool,hour,candle:value[1]};
  }
  async function saved(file){
    try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  }
  async function inspect(t){
    const prior=await saved(t.file);
    if(prior)return prior;
    const record=await collectTrades({...t,read});
    if(record.complete){
      await mkdir(directory,{recursive:true});
      const temp=t.file+'.'+process.pid+'.tmp';
      await writeFile(temp,JSON.stringify(record));await rename(temp,t.file);
    }
    return record;
  }
  return {
    inspect(params){
      const t=target(params);
      if(!pending.has(t.file))pending.set(t.file,inspect(t).finally(()=>pending.delete(t.file)));
      return pending.get(t.file);
    },
    async transaction(params){
      const t=target(params),record=await saved(t.file);
      const rowId=params.get('row'),signature=params.get('signature');
      const rows=record?.complete?record.trades:[];
      const matching=rows.filter(row=>rowId===null?row.signature===signature:row.id===rowId);
      if(matching.length!==1)throw RangeError('Choose one trade row from a complete inspection.');
      const [trade]=matching;
      const duplicateAmounts=Boolean(trade.fromUnits && trade.toUnits && rows.some(row=>
        row.id!==trade.id && row.signature===trade.signature && row.from===trade.from && row.to===trade.to &&
        row.fromUnits===trade.fromUnits && row.toUnits===trade.toUnits));
      return {trade,pool:t.pool,hour:t.hour,duplicateAmounts};
    }
  };
}

// Finality is requested explicitly. Account references and balance metadata do not establish trader intent.
export async function finalizedTransaction({trade,pool,hour,duplicateAmounts=false},fetcher=fetch){
  const request={jsonrpc:'2.0',id:1,method:'getTransaction',params:[trade.signature,
    {commitment:'finalized',encoding:'jsonParsed',maxSupportedTransactionVersion:1}]};
  const response=await fetcher('https://api.mainnet.solana.com',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('RPC lookup unavailable.');
  const payload=await response.json();
  if(payload.error || payload.id!==1 || payload.jsonrpc!=='2.0')throw Error('RPC lookup unavailable.');
  const tx=payload.result;
  if(tx===null)return {status:'unavailable'};
  if(!Number.isSafeInteger(tx?.slot) || tx.transaction?.signatures?.[0]!==trade.signature ||
      !tx.meta || !Object.hasOwn(tx.meta,'err'))throw Error('Incomplete transaction evidence.');
  const message=tx.transaction.message;
  const balances=[...(tx.meta.preTokenBalances??[]),...(tx.meta.postTokenBalances??[])];
  const instructions=[...(message?.instructions??[]),...(tx.meta.innerInstructions??[]).flatMap(g=>g.instructions??[])];
  const blockTime=Number.isSafeInteger(tx.blockTime) && Math.abs(tx.blockTime)<=8.64e12 ? tx.blockTime : null;
  const hourStatus=blockTime===null?'unavailable':blockTime>=hour && blockTime<hour+3600?'inside':'outside';
  const slotMatches=trade.slot===tx.slot,success=tx.meta.err===null;
  const orca=success?orcaEvidence(tx,pool,trade,slotMatches && hourStatus==='inside',duplicateAmounts):null;
  return {status:success?'finalized-success':'finalized-failure',slot:tx.slot,blockTime,hourStatus,slotMatches,orca,
    poolInInstructions:instructions.some(i=>i.accounts?.includes(pool)),
    bothMints:balances.some(b=>b.mint===sol)&&balances.some(b=>b.mint===usdc)};
}
