import test from 'node:test';
import assert from 'node:assert/strict';
import {listedAssets,marketView} from '../src/markets-feed.mjs';

test('movers compare magnitude in the top 100 and keep signed values and missing observations distinct',async()=>{
  const data=await marketView('movers',async path=>{
    assert.match(path,/per_page=100/);
    return [3,-12,null,0].map((change,i)=>({id:String(i),name:'Coin '+i,price_change_percentage_24h:change}));
  });
  assert.deepEqual(data.rows.map(r=>r.change),[-12,3,0]);
  assert.equal(data.rows[0].price,null);
});
test('ecosystem views use the Solana category and reject unknown views',async()=>{
  for(const view of ['coins','movers']){
    const report=await marketView(view,async path=>{assert.equal(new URL(path,'https://test.invalid').searchParams.get('category'),'solana-ecosystem');return [];});
    assert.deepEqual(report.rows,[]);
  }
  await assert.rejects(marketView('everything',()=>assert.fail()),RangeError);
});
test('a failed ecosystem list is unavailable (null), never an empty list',async()=>{
  const asset={id:'solana',name:'Solana',symbol:'SOL'};
  assert.deepEqual(await listedAssets(async view=>{assert.equal(view,'coins');return {assets:[asset]};}),[asset]);
  assert.equal(await listedAssets(async()=>{throw Error('CoinGecko returned HTTP 429.');}),null);
});
