import test from 'node:test';
import assert from 'node:assert/strict';
import {checkClaim,claimId,replay} from '../src/claim-check.mjs';
import {sampleRead,sampleMint} from '../src/sample.mjs';

const mint = 'So11111111111111111111111111111111111111112';
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const noon = Date.UTC(2026,11,2,12);
const story = {coin:'solana',direct:true,title:'Sample SOL story',url:'https://example.org/story',time:noon+1,publisher:'Fixture'};
const later = ()=>noon+4*3600000;

async function read(path) {
  if (path.includes('/tokens/')) {
    const list = await sampleRead(path);
    return JSON.parse(JSON.stringify(list).replaceAll(sampleMint,mint).replaceAll('1'.repeat(31)+'3',usdc));
  }
  const base = path.includes('token=base');
  const rows = Array.from({length:7},(_,i)=>[(noon/1000)+(i-3)*3600,1,1,1,1,
    i===3?999999:i<3?100:base?200:20]);
  return {meta:{base:{address:mint},quote:{address:usdc}},data:{attributes:{ohlcv_list:rows}}};
}

test('frozen source observations reproduce the split windows, signed changes and gain shares',async()=>{
  const saved=await checkClaim(story,read,later);
  assert.deepEqual(replay(JSON.parse(JSON.stringify(saved.inputs))),saved.result);
  assert.equal(saved.result.status,'rose');
  assert.deepEqual(saved.result.pools.map(p=>[p.before,p.after,p.change,p.shareOfGains]),[[300,600,300,1],[300,60,-240,0]]);
  assert.equal(saved.result.after-saved.result.before,60);
  assert.equal(saved.inputs.charts.length,2);
  assert.match(saved.inputs.charts[1].path,/token=quote/);
  assert.match(saved.inputs.charts[0].path,/limit=175/,'the six hours, the publication hour and seven earlier days');
  assert.ok(saved.inputs.story.url);
});

test('exact-hour publication uses adjacent complete windows, pending checks consume no API requests',async()=>{
  const exact={...story,time:noon};
  const pending = await checkClaim(exact,()=>assert.fail('upstream read'),()=>noon+3*3600000-1);
  assert.equal(pending.result.status,'pending');
  const done=await checkClaim(exact,read,()=>noon+3*3600000);
  assert.equal(done.result.window.beforeEnd,done.result.window.afterStart);
  assert.match(done.inputs.charts[0].path,/limit=174/);
  assert.notEqual(claimId(story),claimId({...story,title:'Updated headline'}));
  assert.equal(claimId({...story,coin:'bitcoin'}),null);
});

test('partial coverage, ambiguous hours, wrong mints and upstream failures withhold combined results',async()=>{
  const {inputs}=await checkClaim(story,read,later);
  for (const change of [
    i=>i.discovery.data.data.pop(),
    i=>i.charts.pop(),
    i=>i.charts[0].data.data.attributes.ohlcv_list.pop(),
    i=>i.charts[0].data.meta.base.address='unrelated',
    i=>i.charts[0].data.data.attributes.ohlcv_list.push(i.charts[0].data.data.attributes.ohlcv_list[0]),
    i=>i.charts[1].data.data.attributes.ohlcv_list[0][5]=-1
  ]) {
    const copy=structuredClone(inputs);change(copy);
    assert.equal(replay(copy).status,'insufficient');
    assert.equal(replay(copy).before,undefined);
  }
  const unavailable=await checkClaim(story,p=>p.includes('token=quote')?Promise.reject(Error()):read(p),later);
  assert.equal(unavailable.result.status,'insufficient');
  assert.ok(unavailable.inputs.charts[1].error);
});

test('zero observations are valid, and a decrease or tie produces no positive-growth claim',async()=>{
  const {inputs}=await checkClaim(story,read,later);
  for (const chart of inputs.charts) for(const row of chart.data.data.attributes.ohlcv_list) row[5]=0;
  assert.equal(replay(inputs).status,'flat');
  assert.equal(replay(inputs).pools[0].shareOfGains,null);
  inputs.charts[1].data.data.attributes.ohlcv_list[0][5]=30;
  assert.equal(replay(inputs).status,'fell');
});

test('the archive follows a pending window after restart and rotation and keeps earlier editions',async t=>{
  const {createClaimDesk}=await import('../src/claim-desk.mjs');
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const directory=await mkdtemp(join(tmpdir(),'vision-archive-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=noon+2000, adjustment=0, outage=false, selections=0;
  const reader=async path=>{
    if(path.includes('/tokens/')) selections++;
    if(outage) throw Error('unavailable');
    const data=await read(path);
    if(!path.includes('/tokens/')) data.data.attributes.ohlcv_list.at(-1)[5]+=adjustment;
    return data;
  };
  const open=()=>createClaimDesk({directory,read:reader,clock:()=>now});
  let desk=await open();
  const id=claimId(story);
  await desk.tick([story,story]);
  assert.equal(desk.lookup(id,null).result.status,'pending');
  assert.equal(selections,0);
  desk=await open();now=later();
  await Promise.all([desk.tick([]),desk.tick([])]);
  const first=desk.lookup(id,'2');
  assert.equal(first.result.status,'rose');
  assert.equal(desk.lookup(id,'1').result.status,'pending');
  now+=6*3600000;await desk.tick([]);
  assert.equal(desk.summary(id).version,2);
  now+=6*3600000;adjustment=17;await desk.tick([]);
  assert.equal(desk.summary(id).version,3);
  assert.equal(desk.lookup(id,'3').correction,true);
  assert.equal(desk.lookup(id,'2').result.after,first.result.after);
  assert.equal(desk.lookup(id,'3').result.after,first.result.after+34);
  now+=6*3600000;outage=true;await desk.tick([]);
  assert.equal(desk.summary(id).retrying,true);
  assert.equal(desk.latestFinding().version,3);
  assert.equal(selections,1);
  desk=await open();
  assert.equal(desk.lookup(id,'2').inputs.startedAt,first.inputs.startedAt);
  assert.equal(desk.lookup(id,'4'),null);
});

test('selection rejects lookalike pairs and accepts inverted metadata only for the exact two mints',async()=>{
  const {inputs}=await checkClaim(story,read,later);
  const alien=structuredClone(inputs.discovery.data.data[0]);
  alien.relationships.quote_token.data.id='solana_'+sampleMint;
  alien.attributes.address='1'.repeat(31)+'7';
  alien.id='solana_'+alien.attributes.address;
  alien.attributes.reserve_in_usd='999999999';
  inputs.discovery.data.data.unshift(alien);
  const chart=inputs.charts[0].data;
  [chart.meta.base,chart.meta.quote]=[chart.meta.quote,chart.meta.base];
  assert.equal(replay(inputs).status,'rose');
  chart.meta.base.address=sampleMint;
  assert.equal(replay(inputs).status,'insufficient');
});

test('pulse uses measured hours and one USD price source, with gaps for zero trades or inconsistent prices', async()=>{
  const {pulseData}=await import('../web/pulse-data.js');
  const record=await checkClaim(story,read,later);
  const rows=record.inputs.charts[0].data.data.attributes.ohlcv_list;
  const set=(row,[o,h,l,c,v])=>{row.splice(1,5,o,h,l,c,v);};
  set(rows[0],[10,15,8,12,100]);
  set(rows[1],[10,9,8,12,100]);
  set(rows[2],[10,15,8,12,0]);
  record.result=replay(record.inputs);
  const pulse=pulseData(record);
  assert.equal(pulse.hours.length,6);
  assert.ok(pulse.hours.every(h=>h.time!==noon/1000));
  assert.deepEqual(pulse.hours[0].price,{low:8,high:15,close:12});
  assert.equal(pulse.hours[1].price,null);
  assert.equal(pulse.hours[2].price,null);
  assert.equal(pulse.peak,220);
  assert.equal(pulse.hours.filter(h=>h.total===pulse.peak).length,3);
  const meta=record.inputs.charts[0].data.meta;
  [meta.base,meta.quote]=[meta.quote,meta.base];
  assert.equal(pulseData(record).priceIndex,-1);
  assert.equal(pulseData(record).hours[0].total,200);
  assert.equal(pulseData({...record,result:{...record.result,status:'insufficient'}}),null);
});

test('a provider revision to a plotted close keeps the original evidence and publishes a new edition',async t=>{
  const {createClaimDesk}=await import('../src/claim-desk.mjs');
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {pulseData}=await import('../web/pulse-data.js');
  const directory=await mkdtemp(join(tmpdir(),'vision-price-edition-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let now=later(),close=1;
  const desk=await createClaimDesk({directory,clock:()=>now,read:async path=>{
    const data=await read(path);
    if(path.includes('token=base')){
      const row=data.data.attributes.ohlcv_list[0];
      row[2]=2;row[4]=close;
    }
    return data;
  }});
  const id=claimId(story);
  await desk.tick([story]);now+=6*3600000;close=1.25;await desk.tick([]);
  assert.equal(desk.summary(id).version,2);
  assert.deepEqual(desk.lookup(id,'1').result,desk.lookup(id,'2').result);
  assert.equal(pulseData(desk.lookup(id,'1')).hours[0].price.close,1);
  assert.equal(pulseData(desk.lookup(id,'2')).hours[0].price.close,1.25);
});
