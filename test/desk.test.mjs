import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,dailyVolume,pulse,trendPath} from '../src/desk.mjs';
import {assetInCatalog} from '../src/markets-feed.mjs';
import {sampleMint} from '../src/sample.mjs';
const start=Date.UTC(2026,11,2)/1000;
const now=(start+7200)*1000;
const rows=[[start,1,2,1,2,75],[start+3600,1,1,1,1,25]];
const noRead=async()=>assert.fail('unexpected API call');

test('directs a price or rolling volume question to the exact coin ID and handles missing or stale fields',async()=>{
  const read=async path=>{
    assert.match(path,/^\/simple\/price\?ids=solana&/);
    return {solana:{usd:100,usd_24h_vol:null,last_updated_at:start}};
  };
  assert.match((await answer('What is the price of SOL?',read,now)).detail,/over 15 minutes/);
  assert.match((await answer('SOL 24h volume',read,now)).title,/No verified/);
  for(const q of ['price of BTC','price of bitcoin','Ethereum 24h volume','news for bitcoin','BTC price tomorrow','BTC vs ETH','why did BTC rise?','btc price yesterday']) {
    assert.deepEqual((await answer(q,noRead,now)).sources,[]);
  }
});
test('daily volume checks all completed hours, zero observations, duplicates and ties',()=>{
  assert.equal(dailyVolume(rows,start,start+7200).share,75);
  for(const invalid of [[rows[0]], [rows[0],rows[0]], [[...rows[1].slice(0,5),-2],rows[0]]]) {
    assert.equal(dailyVolume(invalid,start,start+7200),null);
  }
  const equal=rows.map(r=>[...r.slice(0,5),20]);
  assert.equal(dailyVolume(equal,start,start+7200).peaks.length,2);
  assert.equal(dailyVolume(equal.map(r=>[...r.slice(0,5),0]),start,start+7200),null);
  assert.equal(dailyVolume([rows[0],[...rows[1].slice(0,5),0]],start,start+7200).share,100);
});
test('scope of a pool question uses the UTC day or rolling 24 completed hours explicitly',async()=>{
  const q='Busiest hour for pool '+sampleMint;
  assert.match((await answer(q,noRead,start*1000)).title,/first UTC hour/);
  const res=await answer(q,async path=>{
    assert.ok(path.endsWith('before_timestamp='+(now/1000-1)+'&limit=2'));
    return {data:{attributes:{ohlcv_list:rows}}};
  },now);
  assert.match(res.title,/75.0%/);
  assert.deepEqual(res.hours,rows.map(row=>[row[0],row[5]]));
  await answer(q+' last 24 hours',async path=>{
    assert.ok(path.endsWith('&limit=24'));return {data:{attributes:{ohlcv_list:[]}}};
  },now);
});
test('discovery preserves trending order, rejects foreign IDs and leaves missing volume unavailable',async()=>{
  const item={id:'solana_'+sampleMint,type:'pool',attributes:{address:sampleMint,name:'Market',volume_usd:{h24:null}}};
  const data=await pulse(async path=>{assert.equal(path,trendPath);return {data:[{...item,id:'eth_'+sampleMint},item,item]};});
  assert.equal(data.pools.length,1);assert.equal(data.pools[0].volume,null);
});

test('follow-up questions recheck the last ecosystem asset before making a provider request',async()=>{
  const jupiter={id:'jupiter-exchange-solana',name:'Jupiter',symbol:'JUP'};
  let catalog=[jupiter];
  const assetFor=(coin,options)=>assetInCatalog(catalog,coin,options);
  const read=async path=>{
    assert.match(path,/ids=jupiter-exchange-solana&/);
    return {'jupiter-exchange-solana':{usd:1,usd_24h_vol:200,last_updated_at:start}};
  };
  const first=await answer('What is the price of JUP?',read,now,null,assetFor);
  assert.equal(first.coin,jupiter.id);
  const next=await answer('What about its volume?',read,now,first.coin,assetFor);
  assert.match(next.title,/jupiter-exchange-solana 24h volume is \$200/);
  assert.deepEqual((await answer('And its volume?',noRead,now,'x&ids=y')).sources,[]);
  catalog=[{id:'another',name:'Another token',symbol:jupiter.id.toUpperCase()}];
  assert.deepEqual((await answer('And its volume?',noRead,now,first.coin,assetFor)).sources,[]);
  catalog=[jupiter,{id:'different-jup',name:'Another Jupiter',symbol:'JUP'}];
  await assert.rejects(answer('Price of JUP',noRead,now,null,assetFor),/matches multiple/);
  assert.equal((await answer('Price of jupiter-exchange-solana',read,now,null,assetFor)).coin,jupiter.id);
  catalog=null;
  await assert.rejects(answer('Price of JUP',noRead,now,null,assetFor),/list is unavailable/);
});
