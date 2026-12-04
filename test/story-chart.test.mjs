import test from 'node:test';
import assert from 'node:assert/strict';
import {solanaAsset} from '../src/coverage.mjs';
import {sol,usdc} from '../src/orca-evidence.mjs';
import {candlePath,candles,chartSpan,createStoryCharts,discoveryPath,globalPoints,largestTrades,priceMoves,solUsdcPool,tapePath} from '../src/story-chart.mjs';

const minute=60000,hour=60*minute;
const publication=Date.UTC(2026,11,3,14,5);
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes){
  let n=bytes.reduce((value,byte)=>value*256n+BigInt(byte),0n),text='';
  while(n){text=alphabet[Number(n%58n)]+text;n/=58n;}
  return '1'.repeat(bytes.findIndex(byte=>byte!==0))+text;
}
const key=(size,seed)=>base58(Array.from({length:size},(_,i)=>i?(seed*31+i*7)%256:1+seed%200));
const deep=key(32,1),shallow=key(32,2),other=key(32,3);
const pool=(address,reserve,dex,base,quote)=>({type:'pool',id:'solana_'+address,attributes:{address,name:'pool',reserve_in_usd:String(reserve)},
  relationships:{dex:{data:{id:dex}},base_token:{data:{id:'solana_'+base}},quote_token:{data:{id:'solana_'+quote}}}});
const listing={data:[pool(shallow,1e7,'orca',sol,usdc),pool(other,9e7,'raydium',sol,key(32,9)),pool(deep,2e7,'raydium-clmm',usdc,sol)]};

test('the chart uses the deepest pool that holds both SOL and USDC',()=>{
  assert.deepEqual(solUsdcPool(listing),{address:deep,side:'quote',name:'pool',venue:'raydium-clmm',reserve:2e7});
  assert.equal(solUsdcPool({data:[listing.data[1]]}),null);
  assert.equal(solUsdcPool({}),null);
});

test('candles are kept oldest first inside the window, and malformed or conflicting rows reject the response',()=>{
  const start=publication-chartSpan,end=publication+chartSpan,t=ms=>ms/1000;
  const row=(ms,close=100)=>[t(ms),100,Math.max(101,close),99,close,'2500.5'];
  const response=rows=>({data:{attributes:{ohlcv_list:rows}}});
  const kept=candles(response([row(start+10*minute,'102.5'),row(start),row(start-5*minute),row(end)]),start,end);
  assert.deepEqual(kept.map(c=>[c.time,c.close,c.volume]),[[start,100,2500.5],[start+10*minute,102.5,2500.5]]);
  assert.match(candlePath({address:deep,side:'quote'},start,end),new RegExp('/pools/'+deep+'/ohlcv/minute\\?aggregate=5&currency=usd&token=quote&before_timestamp='+t(end)+'&limit=144&'));
  for(const bad of [[row(start),row(start)],[[t(start)+60,100,101,99,100,1]],[[t(start),100,99,98,100,1]],[[t(start),0,1,0,1,1]],[[t(start),100,101,99]]]){
    assert.equal(candles(response(bad),start,end),null);
  }
  assert.equal(candles({},start,end),null);
  assert.deepEqual(globalPoints({prices:[[publication,1.5],[publication,1.5],[publication+1,-1],[publication-1,'x']]},publication-hour,publication+hour),[[publication,1.5]]);
  assert.equal(globalPoints({prices:[[publication,1.5],[publication,1.6]]},publication-hour,publication+hour),null);
});

const series=(price,{from=publication-chartSpan,to=publication+chartSpan,every=5*minute}={})=>{
  const points=[];
  for(let time=from;time<=to;time+=every)points.push([time,price(time)]);
  return points;
};
// Flat at 100, climbing to 108 at publication, 110 three hours later and back to 109.
const path=time=>time<=publication-3*hour?100:time<=publication?100+8*(time-publication+3*hour)/(3*hour):
  time<=publication+3*hour?108+2*(time-publication)/(3*hour):109;

test('the move is split at publication, and a missing or stale sample leaves that side unmeasured',()=>{
  const moves=priceMoves(series(path),publication,publication+chartSpan);
  assert.ok(Math.abs(moves.before.change-8)<1e-9);
  assert.ok(Math.abs(moves.after.change-(110/108-1)*100)<1e-9);
  assert.ok(Math.abs(moves.since.change-(109/108-1)*100)<1e-9);
  assert.equal(moves.after.complete,true);assert.equal(moves.lead,'before');
  assert.ok(Math.abs(moves.shareBefore-8/(8+(110/108-1)*100))<1e-9);

  const early=priceMoves(series(path,{to:publication+hour}),publication,publication+hour);
  assert.equal(early.after.complete,false);assert.equal(early.after.to[0],publication+hour);
  assert.ok(Math.abs(early.after.change-((108+2/3)/108-1)*100)<1e-9);

  const later=priceMoves(series(path,{from:publication+5*minute}),publication,publication+chartSpan);
  assert.equal(later.before.change,null);assert.equal(later.lead,null);
  const gap=series(path).filter(([time])=>time<publication-2*hour || time>publication+30*minute);
  assert.equal(priceMoves(gap,publication,publication+chartSpan).before.to,null);
  assert.equal(priceMoves(series(()=>100.01),publication,publication+chartSpan).lead,'flat');
  const hourly=priceMoves(series(path,{every:hour}),publication,publication+chartSpan);
  assert.notEqual(hourly.before.change,null,'hourly observations can align with the window boundaries');
  assert.equal(priceMoves([[publication,1]],publication,publication+hour),null);
  const fresh=priceMoves(series(path,{to:publication}),publication,publication+2*minute);
  assert.equal(fresh.after.change,null,'no sample after publication yet');assert.equal(fresh.since.change,null);assert.equal(fresh.lead,null);
});

const trade=(time,usd,bought,seed)=>({id:'solana_fixture_'+seed,type:'trade',attributes:{tx_hash:key(64,seed),block_timestamp:new Date(time).toISOString(),block_number:400000000+seed,
  volume_in_usd:String(usd),from_token_address:bought?usdc:sol,to_token_address:bought?sol:usdc,
  from_token_amount:bought?String(usd):String(usd/140),to_token_amount:bought?String(usd/140):String(usd)}});

test('the tape keeps the largest trades within an hour of publication and says how much of that hour the feed reached',()=>{
  const now=publication+2*hour;
  const rows=[trade(publication-2*hour,9e6,true,1),trade(publication+61*minute,8e6,true,2),
    ...Array.from({length:10},(_,i)=>trade(publication-50*minute+i*10*minute,60000+i*1000,i%2===0,10+i))];
  const tape=largestTrades({data:rows,meta:{next_cursor:null}},publication,now);
  assert.equal(tape.coverage,'full');
  assert.equal(largestTrades({data:[]},publication,now).coverage,'unknown');
  assert.equal(largestTrades({data:[trade(publication,60000,true,90)],meta:{next_cursor:'next'}},publication,now).coverage,'partial');
  assert.deepEqual(tape.trades.map(t=>t.usd),[69000,68000,67000,66000,65000,64000,63000,62000]);
  assert.equal(tape.trades[0].side,'sell');assert.equal(tape.trades[1].side,'buy');
  assert.equal(tape.trades[0].id,'solana_fixture_19','each trade carries CoinGecko’s trade ID');
  const twin={...rows[5],id:'solana_twin',attributes:{...rows[5].attributes,volume_in_usd:'61000'}};
  const twins=largestTrades({data:[rows[5],twin],meta:{next_cursor:null}},publication,now).trades;
  assert.deepEqual(twins.map(t=>t.id).sort(),[rows[5].id,'solana_twin'].sort(),'two swaps in one transaction stay two rows');
  assert.ok(Math.abs(tape.trades[1].sol-68000/140)<1e-9);assert.equal(tape.trades[1].usdc,68000);
  const capped=Array.from({length:300},(_,i)=>trade(publication-10*minute+i*1000,60000,true,100+i));
  assert.equal(largestTrades({data:capped},publication,now).coverage,'partial');
  assert.equal(largestTrades({data:rows},publication,publication+26*hour).coverage,'none');
  assert.equal(largestTrades({data:[...rows,{...rows[0],attributes:{...rows[0].attributes,tx_hash:'not-a-signature'}}]},publication,now),null);
  assert.equal(largestTrades({},publication,now),null);
  const foreign=trade(publication,90000,true,40);foreign.attributes.to_token_address=key(32,7);
  assert.equal(largestTrades({data:[...rows,foreign]},publication,now),null,'a trade in another token rejects the feed');
});

function provider(overrides={}){
  const calls=[];
  const read=async request=>{
    calls.push(request);
    if(request===discoveryPath){if(overrides.discovery)throw Error('down');return overrides.listing ?? listing;}
    if(request.includes('/ohlcv/')){
      if(overrides.chart)throw Error('down');
      // CoinGecko names the requested token as meta.base, whichever side of the pool it sits on.
      const address=request.split('/pools/')[1].split('/')[0],token=new URL(request,'https://x.invalid').searchParams.get('token');
      const relations=(overrides.listing ?? listing).data.find(item=>item.attributes.address===address).relationships;
      const [baseMint,quoteMint]=[relations.base_token,relations.quote_token].map(side=>side.data.id.slice('solana_'.length));
      const [requested,counter]=token==='base' || overrides.poolOrder?[baseMint,quoteMint]:[quoteMint,baseMint];
      return {meta:{base:{address:overrides.wrongMint?requested+'x':requested},quote:{address:overrides.wrongCounter?counter+'x':counter}},
        data:{attributes:{ohlcv_list:series(path,{to:publication+chartSpan-5*minute}).reverse().map(([time,price])=>[time/1000,price,price,price,price,10])}}};
    }
    if(request.includes('/trades?'))return {data:[trade(publication+5*minute,75000,true,5)]};
    if(request.includes('/market_chart/range?'))return {prices:series(()=>1)};
    throw Error('unexpected '+request);
  };
  return {calls,read};
}
const story={url:'https://example.com/sol',title:'SOL jumps 8%',time:publication,tags:['solana']};
const tether={id:'tether',name:'Tether',symbol:'USDT'};

test('a SOL story charts the deepest SOL/USDC pool, and each story version is read once per minute until its window closes',async()=>{
  let now=publication+hour;
  const {calls,read}=provider(),charts=createStoryCharts({read,clock:()=>now});
  const first=await charts(story,[tether,solanaAsset]);
  assert.deepEqual(calls,[discoveryPath,candlePath({address:deep,side:'quote'},publication-chartSpan,now),tapePath({address:deep})]);
  assert.deepEqual(first.market,{kind:'pool',label:'SOL/USDC · Raydium CLMM',pool:deep,venue:'raydium-clmm',side:'quote'});
  assert.equal(first.candles.at(-1).time,publication+55*minute);
  assert.equal(first.moves.lead,'before');assert.equal(first.tape.trades.length,1);
  const chartReads=()=>calls.filter(request=>request.includes('/ohlcv/')).length;
  await charts(story,[solanaAsset]);assert.equal(calls.length,3);
  now+=minute;await charts(story,[solanaAsset]);assert.equal(chartReads(),2,'the open window refreshes');
  assert.equal(calls.filter(request=>request===discoveryPath).length,1,'the pool listing is kept for an hour');
  now=publication+chartSpan+minute;await charts(story,[solanaAsset]);assert.equal(chartReads(),3);
  now+=5*hour;await charts(story,[solanaAsset]);assert.equal(chartReads(),3,'a closed window is kept');
  await charts({...story,title:'SOL jumps 9%'},[solanaAsset]);assert.equal(chartReads(),4,'a revised headline is a new chart');
});

test('other assets chart the labelled global price, and an unavailable pool or chart is retried after a minute',async()=>{
  let now=publication+hour;
  const global=provider(),charts=createStoryCharts({read:global.read,clock:()=>now});
  const report=await charts({...story,tags:['tether']},[tether]);
  assert.deepEqual(global.calls,['/coins/tether/market_chart/range?vs_currency=usd&from='+(publication-chartSpan)/1000+'&to='+now/1000+'&precision=full']);
  assert.equal(report.market.label,'USDT/USD · global price across all markets');assert.equal(report.tape,null);
  assert.equal(report.moves.lead,'flat');

  const failing=provider({discovery:true}),fallback=createStoryCharts({read:failing.read,clock:()=>now});
  assert.equal((await fallback(story,[solanaAsset])).market.kind,'global');
  now+=minute;await fallback(story,[solanaAsset]);
  assert.equal(failing.calls.filter(request=>request===discoveryPath).length,2);

  const blank=provider({chart:true}),partial=createStoryCharts({read:blank.read,clock:()=>now});
  const missing=await partial(story,[solanaAsset]);
  assert.equal(missing.candles,null);assert.equal(missing.moves,null);assert.equal(missing.tape.trades.length,1);
});

test('a closed clock window still needs a nearby endpoint to report a measured move',()=>{
  const points=[[publication-3*hour,100],[publication,101],[publication+30*minute,110]];
  const moves=priceMoves(points,publication,publication+3*hour);
  assert.equal(moves.before.change!==null,true);
  assert.deepEqual(moves.after,{change:null,from:[publication,101],to:null,closed:true,complete:false});
  assert.equal(moves.lead,null);
  const preOnly=priceMoves([[publication-3*minute,100],[publication-2*minute,101]],publication,publication+minute);
  assert.equal(preOnly.after.change,null);
  assert.equal(preOnly.since.change,null);
});

test('the tape validates the dollar threshold and distinct provider trade IDs',()=>{
  const below=trade(publication,49999,true,1),hit=trade(publication,50000,true,2);
  const shared={...hit,id:'solana_another_trade',attributes:{...hit.attributes,volume_in_usd:'52000'}};
  const r=largestTrades({data:[below,hit,hit,shared]},publication,publication+hour);
  assert.deepEqual(r.trades.map(row=>row.usd),[52000,50000]);
  assert.equal(largestTrades({data:[hit,{...shared,id:hit.id}]},publication,publication+hour),null);
});

test('an unfinished candle cannot extend the story window and a wrong mint cannot label the chart',async()=>{
  const mid=publication+2*minute;
  const response={data:{attributes:{ohlcv_list:[[publication/1000,100,100,100,100,10]]}}};
  assert.deepEqual(candles(response,publication,mid),[]);
  assert.equal(candles(response,publication,publication+5*minute).length,1);

  const bad=provider({wrongMint:true}),charts=createStoryCharts({read:bad.read,clock:()=>publication+hour});
  const report=await charts(story,[solanaAsset]);
  assert.equal(report.candles,null);
  assert.equal(report.moves,null);
});

test('a closed SOL window retries a temporary global fallback',async()=>{
  let now=publication+chartSpan+minute,down=true;
  const ok=provider(),read=async path=>{
    if(path===discoveryPath && down)throw Error('unavailable');
    return ok.read(path);
  };
  const chart=createStoryCharts({read,clock:()=>now});
  assert.equal((await chart(story,[solanaAsset])).market.kind,'global');
  now+=minute;
  down=false;
  assert.equal((await chart(story,[solanaAsset])).market.kind,'pool');
});

test('candles are accepted only when meta.base is SOL, for SOL as the pool’s quote or base token',async()=>{
  const now=publication+hour;
  const quoteSide=await createStoryCharts({read:provider().read,clock:()=>now})(story,[solanaAsset]);
  assert.equal(quoteSide.market.side,'quote');assert.ok(quoteSide.candles.length);
  const poolOrder=await createStoryCharts({read:provider({poolOrder:true}).read,clock:()=>now})(story,[solanaAsset]);
  assert.equal(poolOrder.candles,null,'meta in pool order is not CoinGecko’s shape');
  const otherPair=await createStoryCharts({read:provider({wrongCounter:true}).read,clock:()=>now})(story,[solanaAsset]);
  assert.equal(otherPair.candles,null,'the other token must be USDC');
  const baseFirst={data:[pool(deep,2e7,'orca',sol,usdc)]};
  const baseSide=await createStoryCharts({read:provider({listing:baseFirst}).read,clock:()=>now})(story,[solanaAsset]);
  assert.equal(baseSide.market.side,'base');assert.ok(baseSide.candles.length);
});

