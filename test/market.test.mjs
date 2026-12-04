import test from 'node:test';
import assert from 'node:assert/strict';
import {isAddress,selectPools,measure,snapshot,provider,windowClose} from '../src/market.mjs';
import {sampleRead,sampleMint,sampleTime} from '../src/sample.mjs';
import {render} from '../src/report.mjs';

const sample=read=>snapshot({read,mint:sampleMint,now:sampleTime,mode:'synthetic'});
const path='/onchain/networks/solana/tokens/'+sampleMint+'/pools?page=1';

test('matches canonical 32-byte Base58 inputs',()=>{
  assert.ok(isAddress(sampleMint));
  assert.ok(isAddress('So11111111111111111111111111111111111111112'));
  for(const bad of ['1'.repeat(33),'1'.repeat(31),'z'.repeat(44),'0'.repeat(32),'',null]) assert.equal(isAddress(bad),false);
});

test('independently reproduces the six-hour comparison for base and quote pools',async()=>{
  const calls=[];
  const report=await sample(async path=>{ calls.push(path); return sampleRead(path); });
  assert.equal(calls.length,3);
  assert.match(calls[1],/token=base/);
  assert.match(calls[2],/token=quote/);
  assert.ok(calls[2].includes('before_timestamp='+(report.end-1)));
  assert.deepEqual(report.pools.map(p=>p.evidence.length),[6,6]);
  assert.equal(report.pools[0].evidence[0].time,report.start);
  assert.equal(report.pools[1].evidence.at(-1).time,report.end-3600);
  assert.ok(Math.abs(report.gap-27)<1e-8);
  assert.match(render(report),/Synthetic example · offline/);
});

test('ranks only matching pools by reported reserves and keeps zero or one pool usable',async()=>{
  const response=await sampleRead(path);
  const [a,b]=response.data;
  const foreign={...b,id:b.id.replace('solana_','eth_')};
  const held=selectPools({data:[b,foreign,{...a,attributes:{...a.attributes,reserve_in_usd:null}},a,b]},sampleMint);
  assert.deepEqual(held.map(p=>p.address),[a.attributes.address,b.attributes.address]);
  for(const count of [0,1]){
    const report=await sample(p=>p===path?{data:response.data.slice(0,count)}:sampleRead(p));
    assert.equal(report.gap,null);
    assert.match(render(report),/Insufficient coverage/);
  }
});

test('withholds a number on missing, stale, inactive, invalid or repeated candles and wrong token metadata',async()=>{
  const observed=await sample(sampleRead);
  const pool=observed.pools[0];
  for(const mutate of [
    r=>r.data.attributes.ohlcv_list.pop(),
    r=>r.data.attributes.ohlcv_list.forEach(row=>row[0]-=86400),
    r=>r.data.attributes.ohlcv_list.push(r.data.attributes.ohlcv_list[0]),
    r=>{r.data.attributes.ohlcv_list[0][5]=0;},
    r=>{r.data.attributes.ohlcv_list[0][2]=0.5;},
    r=>{r.meta.base.address='other';}
  ]){
    const response=await sampleRead(pool.chart);mutate(response);
    assert.ok(measure(response,sampleMint,pool.side,windowClose(sampleTime)).reason);
  }
  // A quote-side pool is measured from meta.base, the requested token. Pool order in meta is not accepted.
  const quoteSide=observed.pools[1];assert.equal(quoteSide.side,'quote');
  const poolOrder=await sampleRead(quoteSide.chart);
  [poolOrder.meta.base,poolOrder.meta.quote]=[poolOrder.meta.quote,poolOrder.meta.base];
  assert.match(measure(poolOrder,sampleMint,quoteSide.side,windowClose(sampleTime)).reason,/did not match/);
});

test('escapes provider display text in downloadable HTML',async()=>{
  const report=await sample(sampleRead);
  report.pools[0].name='<script>bad()</script>';
  assert.doesNotMatch(render(report),/<script>/);
  assert.match(render(report),/&lt;script&gt;/);
});

test('adapter requires a key, pins the API host and omits secrets from errors',async()=>{
  assert.throws(()=>provider(' '),/local .env/);
  const read=provider('unit-test-placeholder',async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://pro-api.coingecko.com');
    assert.equal(opts.headers['x-cg-pro-api-key'],'unit-test-placeholder');
    assert.equal(opts.redirect,'error');
    return new Response('restricted content',{status:429});
  });
  for(const unsupported of ['https://example.com','/news?language=en&type=news','/news?coin_id=solana&coin_id=bitcoin',
    '/coins/markets?vs_currency=usd','/coins/markets?category=ethereum-ecosystem',
    '/coins/markets?category=solana-ecosystem&category=ethereum-ecosystem','/onchain/networks/eth/trending_pools',
    '/coins/solana?market_data=true', '/coins/solana/market_chart/range/history?from=1']){
    await assert.rejects(read(unsupported),/Unsupported/);
  }
  await assert.rejects(read('/coins/markets?category=solana-ecosystem'),/HTTP 429/);
  await assert.rejects(read('/news?coin_id=solana&language=en&type=news'),/HTTP 429/);
  await assert.rejects(read('/coins/solana/market_chart/range?from=1&to=2&interval=hourly'),/HTTP 429/);
  await assert.rejects(read('/coins/solana?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false'),/HTTP 429/);
  await assert.rejects(read(path),{message:'CoinGecko returned HTTP 429. No live report was generated.'});
});
