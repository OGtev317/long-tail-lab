import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectTrades,createTradeDesk,finalizedTransaction} from '../src/hour-trades.mjs';

const pool='Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',hour=1796252400;
const sol='So11111111111111111111111111111111111111112',usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sig='1'.repeat(64);
function swap(id,usd,from='1',to='20'){
  return {id:'solana_'+id,type:'trade',attributes:{block_number:17,block_timestamp:new Date(hour*1000).toISOString(),
    tx_hash:sig,volume_in_usd:usd,from_token_address:sol,to_token_address:usdc,from_token_amount:from,to_token_amount:to}};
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
  assert.deepEqual(await check(tx),{status:'finalized-success',slot:17,blockTime:hour,hourStatus:'inside',slotMatches:true,orca:{status:'unconfirmed',poolInstructions:0},poolInInstructions:true,bothMints:true});
  for(const [blockTime,status] of [[hour-1,'outside'],[hour+3599,'inside'],[hour+3600,'outside'],[null,'unavailable']]){
    const checked=await check({...tx,blockTime});
    assert.deepEqual([checked.blockTime,checked.hourStatus,checked.status],[blockTime,status,'finalized-success']);
  }
  assert.deepEqual(await check(null),{status:'unavailable'});
  const other=structuredClone(tx);other.slot++;other.meta.err={custom:1};other.meta.innerInstructions=[];other.meta.postTokenBalances=[];
  assert.deepEqual(await check(other),{status:'finalized-failure',slot:18,blockTime:hour,hourStatus:'inside',slotMatches:false,orca:null,poolInInstructions:false,bothMints:false});
  tx.transaction.signatures=['unrelated'];await assert.rejects(check(tx));
});

test('freezes exact token units and selects by row ID when multiple rows share a signature',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'vision-swaps-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const id='c'.repeat(64),params=new URLSearchParams({id,v:'1',pool,hour:String(hour)});
  const claims={lookup:()=>({result:{status:'flat',pools:[{address:pool,hourly:[[hour,40]]}]}})};
  const read=async()=>page([
    swap(1,'20','0.000000001000','12.345678'),swap(2,'12','12','0.1234567'),
    swap(3,'5','1.234567891','5'),swap(4,'3','1.23456789100','5.000000'),
    swap(5,'1','9007199.254740993','1')
  ]);
  const desk=createTradeDesk({directory,claims,read});
  const record=await desk.inspect(params);
  assert.equal(record.complete,true);
  assert.equal(record.trades[4].fromUnits,'9007199254740993');
  params.set('signature',sig);
  await assert.rejects(desk.transaction(params),RangeError);
  params.set('row','solana_1');
  let chosen=await desk.transaction(params);
  assert.deepEqual([chosen.trade.fromUnits,chosen.trade.toUnits,chosen.duplicateAmounts],['1','12345678',false]);
  params.set('row','solana_2');
  chosen=await desk.transaction(params);
  assert.equal(chosen.trade.toUnits,null);
  params.set('row','solana_3');
  assert.equal((await desk.transaction(params)).duplicateAmounts,true);
  params.set('row','solana_6');
  await assert.rejects(desk.transaction(params),RangeError);

  // Read an inspection written by the earlier release without changing it.
  const legacy={...record,trades:[record.trades[0]]};
  delete legacy.trades[0].fromUnits;
  delete legacy.trades[0].toUnits;
  await writeFile(join(directory,[id,1,pool,hour].join('-')+'.json'),JSON.stringify(legacy));
  params.set('row','solana_1');
  assert.equal((await desk.transaction(params)).trade.fromUnits,undefined);
});

const whirlpool='whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc';
const token='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const trade={signature:sig,slot:17,from:sol,to:usdc,fromUnits:'5000000000',toUnits:'130000000'};
const vaultSol='vault-sol',vaultUsdc='vault-usdc',walletSol='wallet-sol',walletUsdc='wallet-usdc';
function instruction(name,positions){
  const bytes=Buffer.concat([createHash('sha256').update('global:'+name).digest().subarray(0,8),Buffer.alloc(52)]);
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let encoding='';
  for(let value=BigInt('0x'+bytes.toString('hex'));value;value/=58n)encoding=alphabet[Number(value%58n)]+encoding;
  const accounts=Array(24).fill('unrelated');
  for(const [index,address] of Object.entries(positions))accounts[index]=address;
  return {programId:whirlpool,data:encoding,accounts};
}
function transfers(height,toUnits=trade.toUnits){
  return [
    {programId:token,stackHeight:height,parsed:{type:'transfer',info:{source:walletSol,destination:vaultSol,amount:trade.fromUnits}}},
    {programId:token,stackHeight:height,parsed:{type:'transferChecked',info:{source:vaultUsdc,destination:walletUsdc,mint:usdc,tokenAmount:{amount:toUnits}}}}
  ];
}
function transaction(top,groups){
  return {slot:17,blockTime:hour,version:1,transaction:{signatures:[sig],message:{
    instructions:top,accountKeys:[{pubkey:vaultSol,source:'lookupTable'},vaultUsdc]
  }},meta:{err:null,innerInstructions:groups,preTokenBalances:[{accountIndex:0,mint:sol},{accountIndex:1,mint:usdc}]}};
}
const checkTx=(result,row=trade,duplicateAmounts=false)=>finalizedTransaction({trade:row,pool,hour,duplicateAmounts},async(_url,options)=>{
  assert.equal(JSON.parse(options.body).params[1].maxSupportedTransactionVersion,1);
  return Response.json({id:1,jsonrpc:'2.0',result});
});

test('recognizes the exact Whirlpool and vault positions for direct swaps and both two-hop legs',async()=>{
  const cases=[
    ['swap',{2:pool,4:vaultSol,6:vaultUsdc},null],
    ['swap_v2',{4:pool,8:vaultSol,10:vaultUsdc},null],
    ['two_hop_swap',{2:pool,5:vaultSol,7:vaultUsdc},1],
    ['two_hop_swap',{3:pool,9:vaultSol,11:vaultUsdc},2],
    ['two_hop_swap_v2',{0:pool,8:vaultSol,9:vaultUsdc},1],
    ['two_hop_swap_v2',{1:pool,10:vaultSol,11:vaultUsdc},2]
  ];
  for(const [name,positions,hop] of cases){
    const tx=transaction([instruction(name,positions)],[{index:0,instructions:transfers(2)}]);
    assert.deepEqual((await checkTx(tx)).orca,{status:'matched',poolInstructions:1,instruction:name,index:0,innerIndex:null,hop});
  }
});

test('attributes two rows sharing a v1 routed transaction to different inner swaps',async()=>{
  const swap={...instruction('swap_v2',{4:pool,8:vaultSol,10:vaultUsdc}),stackHeight:2};
  const tx=transaction([{programId:'router'}],[{index:0,instructions:[
    swap,...transfers(3,'120000000'),swap,...transfers(3)
  ]}]);
  const first=await checkTx(tx,{...trade,toUnits:'120000000'});
  const second=await checkTx(tx);
  assert.deepEqual(first.orca,{status:'matched',poolInstructions:2,instruction:'swap_v2',index:0,innerIndex:0,hop:null});
  assert.deepEqual(second.orca,{status:'matched',poolInstructions:2,instruction:'swap_v2',index:0,innerIndex:3,hop:null});
  assert.deepEqual((await checkTx(tx,trade,true)).orca,{status:'ambiguous',poolInstructions:2});
  const dupe=structuredClone(tx);
  dupe.meta.innerInstructions[0].instructions[2].parsed.info.tokenAmount.amount=trade.toUnits;
  assert.deepEqual((await checkTx(dupe)).orca,{status:'ambiguous',poolInstructions:2});
  assert.equal((await checkTx(tx,{...trade,toUnits:undefined})).orca.status,'unconfirmed');
});

test('does not attribute generic references, spoofed programs, other instruction types or truncated data',async()=>{
  const named=instruction('swap',{2:pool,4:vaultSol,6:vaultUsdc});
  for(const candidate of [
    instruction('swap',{1:pool,4:vaultSol,6:vaultUsdc}),instruction('increase_liquidity',{2:pool}),
    {...named,programId:'other-program'},{...named,data:named.data.slice(0,40)}
  ]){
    const tx=transaction([candidate],[{index:0,instructions:transfers(2)}]);
    const result=await checkTx(tx);
    assert.equal(result.poolInInstructions,true);
    assert.deepEqual(result.orca,{status:'unconfirmed',poolInstructions:0});
  }
});

test('requires success, the right slot and hour, exact directed units and direct child transfers',async()=>{
  const swap={...instruction('swap',{2:pool,4:vaultSol,6:vaultUsdc}),stackHeight:2};
  const make=(list)=>transaction([{programId:'router'}],[{index:0,instructions:list}]);
  const normal=()=>make([swap,...transfers(3)]);
  for(const edit of [
    tx=>{tx.slot++;},
    tx=>{tx.blockTime+=3600;},
    tx=>{tx.blockTime=null;},
    tx=>{tx.meta.postTokenBalances=[{accountIndex:0,mint:usdc}];},
    tx=>{tx.meta.innerInstructions[0].instructions[1].parsed.info.source=vaultSol;},
    tx=>{tx.meta.innerInstructions[0].instructions[1].programId='other-program';},
    tx=>{tx.meta.innerInstructions[0].instructions[1].parsed.info.amount='5000000001';},
    tx=>{tx.meta.innerInstructions[0].instructions.push(transfers(3)[0]);}
  ]){
    const tx=normal();
    edit(tx);
    assert.deepEqual((await checkTx(tx)).orca,{status:'unconfirmed',poolInstructions:1});
  }
  for(const list of [
    [swap,{programId:'other',stackHeight:3},...transfers(4)],
    [swap,{programId:'sibling',stackHeight:2},...transfers(3)],
    [...transfers(2),swap]
  ])assert.deepEqual((await checkTx(make(list))).orca,{status:'unconfirmed',poolInstructions:1});
  const missing=normal();missing.meta.innerInstructions=null;
  assert.deepEqual((await checkTx(missing)).orca,{status:'unconfirmed',poolInstructions:0});
  const incomplete=make([swap,...transfers(null)]);
  assert.equal((await checkTx(incomplete)).orca.status,'unconfirmed');
  const failed=normal();failed.meta.err={custom:1};
  const result=await checkTx(failed);
  assert.equal(result.status,'finalized-failure');
  assert.equal(result.orca,null);
});

test('two-hop v2 attributes an intermediate transfer to the selected leg only',async()=>{
  const swap=instruction('two_hop_swap_v2',{0:'first-pool',1:pool,8:'first-in',9:'first-out',10:vaultSol,11:vaultUsdc});
  const amounts=transfers(2);
  amounts[0].parsed.info.source='first-out';
  const tx=transaction([swap],[{index:0,instructions:amounts}]);
  assert.deepEqual((await checkTx(tx)).orca,{
    status:'matched',poolInstructions:1,instruction:'two_hop_swap_v2',index:0,innerIndex:null,hop:2
  });
  amounts[0].parsed.info.destination='another-vault';
  assert.deepEqual((await checkTx(tx)).orca,{status:'unconfirmed',poolInstructions:1});
});
