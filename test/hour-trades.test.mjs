import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectTrades,createTradeDesk,finalizedTransaction} from '../src/hour-trades.mjs';

const pool='Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',hour=1796252400;
const sol='So11111111111111111111111111111111111111112',usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sig='1'.repeat(64);
function swap(id,usd){
  return {id:'solana_'+id,type:'trade',attributes:{block_number:17,block_timestamp:new Date(hour*1000).toISOString(),
    tx_hash:sig,volume_in_usd:usd,from_token_address:sol,to_token_address:usdc}};
}
const page=(data,next_cursor=null)=>({data,meta:{next_cursor}});
const collect=read=>collectTrades({pool,hour,candle:120,read});

test('follows opaque cursors, counts trade IDs across a shared signature and exposes the candle difference',async()=>{
  const first=Array.from({length:10},(_,i)=>swap(i,'10.25'));
  const paths=[];
  const r=await collect(async path=>{
    paths.push(path);
    return paths.length===1?page(first,'+/='):page([first[9],swap(10,'1')]);
  });
  assert.ok(paths[0].includes('from='+hour+'&to='+(hour+3599)));
  assert.ok(paths[1].endsWith('cursor=%2B%2F%3D'));
  assert.equal(r.complete,true);assert.equal(r.pages,2);assert.equal(r.count,11);
  assert.equal(r.summary.total,103.5);assert.equal(r.summary.difference,-16.5);
  assert.equal(r.summary.topCount,10);assert.equal(r.summary.topShare,102.5/103.5*100);
  const empty=await collect(async()=>page([]));
  assert.equal(empty.summary.total,0);assert.equal(empty.summary.topShare,null);
});

test('incomplete pages, malformed trades and conflicting duplicates suppress all derived metrics',async()=>{
  const row=swap(1,'1.50');
  const invalid=(overrides)=>page([{...row,attributes:{...row.attributes,...overrides}}]);
  for(const tail of [
    ()=>{throw Error('rate limit');},()=>({data:[]}),()=>page([],'again'),()=>page([swap(1,'2')]),
    ()=>invalid({volume_in_usd:'NaN'}),()=>invalid({tx_hash:'z'.repeat(88)}),
    ()=>invalid({block_timestamp:new Date((hour+3600)*1000).toISOString()}),
    ()=>invalid({to_token_address:sol})
  ]){
    let step=0;
    const r=await collect(async()=>step++?tail():page([row],'again'));
    assert.equal(r.complete,false);assert.equal(r.summary,null);assert.ok(r.error);
  }
});

test('only measured edition hours can fetch, concurrent reads coalesce and saved records survive restart',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'vision-swaps-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const id='b'.repeat(64),params=new URLSearchParams({id,v:'1',pool,hour:String(hour)});
  const claims={lookup:(key,v)=>key===id && v==='1'?{result:{status:'rose',pools:[{address:pool,hourly:[[hour,9]]}]}}:null};
  let reads=0;
  const read=async()=>{reads++;return page([swap(1,'9')]);};
  let desk=createTradeDesk({directory,claims,read});
  for(const [key,value] of [['id','../'],['v','2'],['hour',String(hour+3600)],['pool',sol]]){
    const bad=new URLSearchParams(params);bad.set(key,value);assert.throws(()=>desk.inspect(bad),RangeError);
  }
  await Promise.all([desk.inspect(params),desk.inspect(params)]);assert.equal(reads,1);
  desk=createTradeDesk({directory,claims,read});
  const r=await desk.inspect(params);assert.equal(r.summary.difference,0);assert.equal(reads,1);
  await assert.rejects(desk.transaction(params),RangeError);
  params.set('signature',sig);assert.equal((await desk.transaction(params)).hour,hour);
});

test('finality check validates the requested signature, result, slot and account evidence independently',async()=>{
  const trade={signature:sig,slot:17};
  const tx={slot:17,blockTime:hour,transaction:{signatures:[sig],message:{instructions:[]}},meta:{err:null,
    innerInstructions:[{instructions:[{accounts:[pool]}]}],preTokenBalances:[{mint:sol}],postTokenBalances:[{mint:usdc}]}};
  const check=async result=>finalizedTransaction({trade,pool,hour},async(url,opts)=>{
    const q=JSON.parse(opts.body);
    assert.equal(new URL(url).protocol,'https:');assert.equal(q.method,'getTransaction');
    assert.deepEqual(q.params,[sig,{commitment:'finalized',encoding:'jsonParsed',maxSupportedTransactionVersion:1}]);
    return Response.json({id:1,jsonrpc:'2.0',result});
  });
  assert.deepEqual(await check(tx),{status:'finalized-success',slot:17,blockTime:hour,hourStatus:'inside',slotMatches:true,poolInInstructions:true,bothMints:true});
  for(const [blockTime,status] of [[hour-1,'outside'],[hour+3599,'inside'],[hour+3600,'outside'],[null,'unavailable']]){
    const checked=await check({...tx,blockTime});
    assert.deepEqual([checked.blockTime,checked.hourStatus,checked.status],[blockTime,status,'finalized-success']);
  }
  assert.deepEqual(await check(null),{status:'unavailable'});
  const other=structuredClone(tx);other.slot++;other.meta.err={custom:1};other.meta.innerInstructions=[];other.meta.postTokenBalances=[];
  assert.deepEqual(await check(other),{status:'finalized-failure',slot:18,blockTime:hour,hourStatus:'inside',slotMatches:false,poolInInstructions:false,bothMints:false});
  tx.transaction.signatures=['unrelated'];await assert.rejects(check(tx));
});
