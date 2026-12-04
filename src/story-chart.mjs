import {isBase58Bytes,selectPools} from './market.mjs';
import {sol,usdc} from './orca-evidence.mjs';
import {solanaAsset} from './coverage.mjs';

const minute=60000,hour=60*minute;
// The chart shows six hours either side of publication. The move comparison uses three hours
// either side, and the evidence tape the largest trades within an hour of publication.
export const chartSpan=6*hour,compareSpan=3*hour,tapeSpan=hour,tapeMinimum=50000,step=5*minute;
// Below this combined move, in percentage points, neither side counts as leading.
export const flatBelow=0.25;
const tapeRows=8,feedCap=300,boundaryTolerance=10*minute;

const number=value=>typeof value==='number'?value:
  typeof value==='string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)?Number(value):NaN;
const venues={orca:'Orca',raydium:'Raydium','raydium-clmm':'Raydium CLMM',meteora:'Meteora','meteora-dlmm':'Meteora DLMM'};
const venueName=id=>venues[id] ?? String(id).replace(/(^|-)([a-z])/g,(_,dash,letter)=>(dash?' ':'')+letter.toUpperCase());

// The same pool listing the scheduled SOL/USDC checks read, narrowed to the deepest pool that holds both mints.
export const discoveryPath='/onchain/networks/solana/tokens/'+sol+'/pools?page=1';
export function solUsdcPool(response){
  if(!Array.isArray(response?.data))return null;
  const pairs=response.data.filter(item=>{
    const relations=item?.relationships,ids=[relations?.base_token?.data?.id,relations?.quote_token?.data?.id];
    return ids.includes('solana_'+sol) && ids.includes('solana_'+usdc);
  });
  return selectPools({data:pairs},sol)[0] ?? null;
}

export function candlePath(pool,from,to){
  return '/onchain/networks/solana/pools/'+pool.address+'/ohlcv/minute?aggregate=5&currency=usd&token='+pool.side+
    '&before_timestamp='+Math.floor(to/1000)+'&limit='+Math.ceil((to-from)/step)+'&include_empty_intervals=true';
}

// Completed five-minute candles inside the requested window, oldest first.
export function candles(response,from,to){
  const rows=response?.data?.attributes?.ohlcv_list;
  if(!Array.isArray(rows))return null;
  const kept=new Map();
  for(const row of rows){
    if(!Array.isArray(row) || row.length<6)return null;
    const [seconds]=row,[open,high,low,close,volume]=row.slice(1,6).map(number);
    const slack=Math.max(open,close)*1e-9;
    if(!Number.isSafeInteger(seconds) || seconds%300 || ![open,high,low,close].every(v=>Number.isFinite(v) && v>0) ||
       !Number.isFinite(volume) || volume<0 || high+slack<Math.max(open,close,low) || low-slack>Math.min(open,close))return null;
    const time=seconds*1000;
    if(time<from || time+step>to)continue;
    if(kept.has(time))return null;
    kept.set(time,{time,open,high,low,close,volume});
  }
  return [...kept.values()].sort((a,b)=>a.time-b.time);
}

export function globalPath(asset,from,to){
  return '/coins/'+asset.id+'/market_chart/range?vs_currency=usd&from='+Math.floor(from/1000)+'&to='+Math.ceil(to/1000)+'&precision=full';
}

// Global price samples inside [from, to]. Invalid samples are skipped; two different prices at one time reject the response.
export function globalPoints(response,from,to){
  if(!Array.isArray(response?.prices))return null;
  const kept=new Map();
  for(const row of response.prices){
    if(!Array.isArray(row))continue;
    const [time,price]=row;
    if(!Number.isSafeInteger(time) || !Number.isFinite(price) || price<=0 || time<from || time>to)continue;
    if(kept.has(time) && kept.get(time)!==price)return null;
    kept.set(time,price);
  }
  return [...kept].sort(([a],[b])=>a-b);
}

// Boundary samples are capped at ten minutes old, even when data is sparse.
export function priceMoves(points,publication,now){
  if(!Array.isArray(points) || points.length<2)return null;
  const at=time=>{
    const point=points.findLast(([stamp])=>stamp<=time);
    return point && time-point[0]<=boundaryTolerance?point:null;
  };
  const change=(from,to)=>{
    if(!from || !to || to[0]<=from[0])return null;
    const value=(to[1]/from[1]-1)*100;
    return Number.isFinite(value)?value:null;
  };
  const afterEnd=publication+compareSpan,closed=afterEnd<=now;
  const start=at(publication-compareSpan),story=at(publication),end=at(Math.min(afterEnd,now));
  const latest=points.findLast(([stamp])=>stamp<=now) ?? null;
  const before=change(start,story),after=end?.[0]>publication?change(story,end):null;
  const total=before===null || after===null?null:Math.abs(before)+Math.abs(after);
  return {
    before:{change:before,from:start,to:story},
    after:{change:after,from:story,to:end,closed,complete:closed && after!==null},
    since:{change:latest?.[0]>publication?change(story,latest):null,from:story,to:latest},
    shareBefore:total?Math.abs(before)/total:null,
    lead:total===null?null:total<flatBelow?'flat':Math.abs(before)>=Math.abs(after)?'before':'after'
  };
}

export function tapePath(pool){
  return '/onchain/networks/solana/pools/'+pool.address+'/trades?trade_volume_in_usd_greater_than='+tapeMinimum;
}

// The largest SOL/USDC trades within an hour of publication. CoinGecko's trade feed covers the past
// 24 hours and at most 300 trades, so the tape reports how much of that window the feed reached.
export function largestTrades(response,publication,now){
  if(!Array.isArray(response?.data))return null;
  const rows=new Map();
  let oldest=now;
  for(const row of response.data){
    const id=row?.id,a=row?.attributes,time=Date.parse(a?.block_timestamp),usd=number(a?.volume_in_usd);
    const from=a?.from_token_address,to=a?.to_token_address;
    if(row?.type!=='trade' || typeof id!=='string' || !id.startsWith('solana_') ||
       !a || !isBase58Bytes(a.tx_hash,64) || !Number.isFinite(time) || !Number.isFinite(usd) || usd<0 ||
       ![sol,usdc].includes(from) || ![sol,usdc].includes(to) || from===to)return null;
    const bought=to===sol;
    const trade={id,signature:a.tx_hash,time,usd,slot:Number.isSafeInteger(a.block_number)?a.block_number:null,side:bought?'buy':'sell',
      sol:number(bought?a.to_token_amount:a.from_token_amount),usdc:number(bought?a.from_token_amount:a.to_token_amount)};
    if(rows.has(id) && JSON.stringify(rows.get(id))!==JSON.stringify(trade))return null;
    rows.set(id,trade);
    oldest=Math.min(oldest,time);
  }
  const cursor=response.meta?.next_cursor;
  const more=typeof cursor==='string' && cursor.length>0;
  const limited=more || response.data.length>=feedCap;
  const reach=Math.max(now-24*hour,limited?oldest:-Infinity);
  const from=publication-tapeSpan,to=Math.min(publication+tapeSpan,now);
  const coverage=to<reach?'none':from<reach?'partial':limited || cursor===null?'full':'unknown';
  return {minimum:tapeMinimum,from,to,coverage,
    trades:[...rows.values()].filter(t=>t.usd>=tapeMinimum && t.time>=Math.max(from,reach) && t.time<=to)
      .sort((a,b)=>b.usd-a.usd || a.time-b.time || a.signature.localeCompare(b.signature)).slice(0,tapeRows)};
}

// One chart per story version. Open windows refresh after a minute; a closed window is kept for six hours.
export function createStoryCharts({read,clock=Date.now}){
  let discovery=null;
  const reports=new Map();
  function deepestPool(){
    if(discovery?.expires>clock())return discovery.promise;
    const entry={expires:clock()+hour};
    entry.promise=read(discoveryPath).then(solUsdcPool,()=>null).then(pool=>{
      if(!pool)entry.expires=clock()+minute;
      return pool;
    });
    discovery=entry;
    return entry.promise;
  }
  async function build(story,asset){
    const now=clock(),from=story.time-chartSpan,to=Math.min(story.time+chartSpan,now);
    const base={asset:{id:asset.id,name:asset.name,symbol:asset.symbol},publication:story.time,from,until:story.time+chartSpan,retrieved:now};
    const pool=asset.id===solanaAsset.id?await deepestPool():null;
    if(pool){
      const sources=[candlePath(pool,from,to),tapePath(pool)];
      const [chart,feed]=await Promise.all(sources.map(path=>read(path).catch(()=>null)));
      // CoinGecko names the requested token, SOL here, as meta.base on whichever side of the pool it sits.
      const matches=chart?.meta?.base?.address===sol && chart?.meta?.quote?.address===usdc;
      const series=matches?candles(chart,from,to):null;
      return {...base,sources,candles:series,
        market:{kind:'pool',label:'SOL/USDC · '+venueName(pool.venue),pool:pool.address,venue:pool.venue,side:pool.side},
        moves:series?.length?priceMoves(series.map(c=>[c.time+step,c.close]),story.time,now):null,
        tape:largestTrades(feed,story.time,now)};
    }
    const source=globalPath(asset,from,to);
    const points=globalPoints(await read(source).catch(()=>null),from,to);
    return {...base,sources:[source],points,
      market:{kind:'global',label:(asset.symbol || asset.name)+'/USD · global price across all markets'},
      moves:points?.length?priceMoves(points,story.time,now):null,tape:null};
  }
  return function get(story,eligible){
    const asset=eligible.find(a=>a.id===solanaAsset.id) ?? eligible[0];
    const key=JSON.stringify([story.url,story.title,story.time,asset.id]);
    const prior=reports.get(key);
    if(prior?.expires>clock())return prior.promise;
    const entry={expires:Infinity};
    entry.promise=build(story,asset).then(report=>{
      const series=report.candles ?? report.points;
      const settled=story.time+chartSpan<=report.retrieved && series?.length &&
        (report.market.kind==='pool'?report.tape:asset.id!==solanaAsset.id);
      entry.expires=clock()+(settled?6*hour:minute);
      return report;
    },error=>{entry.expires=0;throw error;});
    if(reports.size>=200)reports.delete(reports.keys().next().value);
    reports.set(key,entry);
    return entry.promise;
  };
}
