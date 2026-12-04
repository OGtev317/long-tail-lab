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
test('coin logos stay CoinGecko image links and stay out of the asset list',async()=>{
  const logo='https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756';
  const view=await marketView('coins',async()=>[{id:'solana',name:'Solana',symbol:'sol',image:logo},
    ...['http://coin-images.coingecko.com/coins/images/1/large/a.png','https://evil.example/coins/images/2/large/b.png',
      'https://user@coin-images.coingecko.com/coins/images/3/large/c.png','https://coin-images.coingecko.com/markets/images/4/large/d.png',
      'https://coin-images.coingecko.com:8443/coins/images/5/large/e.png','not a url',null]
      .map((image,i)=>({id:'coin-'+i,name:'Coin '+i,symbol:'c'+i,image}))]);
  assert.deepEqual(view.logos,{solana:'https://coin-images.coingecko.com/coins/images/4128/small/solana.png?1718769756'});
  assert.equal(view.rows[0].image,view.logos.solana);
  assert.ok(view.rows.slice(1).every(row=>row.image===null));
  assert.deepEqual(view.assets[0],{id:'solana',name:'Solana',symbol:'SOL'});
});
