import test from 'node:test';
import assert from 'node:assert/strict';
import {marketNews,solanaAsset} from '../src/coverage.mjs';
import {answer} from '../src/desk.mjs';
import {bracket} from '../web/coverage.js';
const now=Date.UTC(2026,11,2,12);
const row={type:'news',title:'SOL liquidity update',source_name:'Example newsroom',url:'https://example.org/story',related_coin_ids:['solana'],posted_at:new Date(now-60000).toISOString()};
test('coverage keeps recent, time-stamped exact-ID stories with distinct HTTPS publisher links',async()=>{
  const read=async path=>{
    assert.match(path,/^\/news\?coin_id=solana&/);
    return [row,{...row,url:row.url+'#section'},{...row,url:'javascript:abc'},{...row,url:row.url+'/wrong-tag',related_coin_ids:['bitcoin-cash']},{...row,type:'guide'},
      {...row,url:row.url+'/other',title:'Bitcoin market update'},
      {...row,url:row.url+'/ambiguous',title:'Shares at a sol per unit'},
      {...row,posted_at:new Date(now+1000).toISOString()},{...row,posted_at:new Date(now-8*86400000).toISOString()}];
  };
  const result=await marketNews(solanaAsset,read,now);assert.equal(result.stories.length,1);assert.equal(result.stories[0].time,now-60000);
  for(const q of ['News for SOL','SOL news','What about its news?'])assert.deepEqual((await answer(q,read,now,'solana')).stories,result.stories);
  await assert.rejects(marketNews({id:'x&test'},()=>assert.fail()),RangeError);
  assert.deepEqual((await marketNews(solanaAsset,async()=>[],now)).stories,[]);
  await assert.rejects(marketNews(solanaAsset,async()=>({}),now),/unreadable/);
});

test('a tagged stablecoin headline has to name Solana or SOL',async()=>{
  const tether={id:'tether',name:'Tether',symbol:'USDT'};
  const titles=['Tether mints USDT on Tron','USDT liquidity deepens on Solana','Tether liquidity improves against SOL','Tether announces a new SOLution'];
  const read=async()=>titles.map((title,i)=>({...row,title,url:row.url+i,related_coin_ids:['tether']}));
  const {stories}=await marketNews(tether,read,now);
  assert.deepEqual(stories.map(story=>story.title),titles.slice(1,3));
});
test('publication requires surrounding actual samples within the gap limit',()=>{
  const points=[[100,1],[200,2],[700,7]];
  for(const t of [100,150,199])assert.deepEqual(bracket(points,t,120),{before:0,after:1});
  for(const t of [99,200,310,700,701])assert.equal(bracket(points,t,120),null);
  assert.equal(bracket([],150,120),null);
});

test('article thumbnails stay with their source story and missing or invalid images keep the headline readable',async()=>{
  const urls=['https://assets.coingecko.com/articles/images/1/large/a.?123','https://coin-images.coingecko.com/posts/images/2/large/b.jpg',
    null,'http://assets.coingecko.com/articles/images/3','https://unrelated.example/articles/images/4','https://user@assets.coingecko.com/articles/images/5','invalid'];
  const report=await marketNews(solanaAsset,async()=>urls.map((image,i)=>({...row,image,url:row.url+i})),now);
  assert.deepEqual(report.stories.map(s=>[s.url,s.image]),urls.map((image,i)=>[row.url+i,i<2?image:null]));
});
