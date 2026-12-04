import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeStories,observe,createWatcher} from '../src/story-watch.mjs';

const start=Date.UTC(2026,11,2,12);
const asset={id:'usd-coin',name:'USD Coin',symbol:'USDC'};
const article=(id,title,time=start-300000)=>({url:'https://example.org/'+id,title,time,publisher:'Example'});
const candidate=(id,title,time)=>({asset,article:article(id,title,time)});
test('each article has its own identity, metric, and revision record',()=>{
  const input=[candidate('one','USDC depegs'),candidate('two','USD Coin trading volume climbs'),
    candidate('three','USDC market cap sets a record'),candidate('four','Unrelated firm announces launch')];
  const stories=mergeStories([],input,start);
  assert.deepEqual(stories.map(s=>s.metric),['peg','cap','volume']);
  const updated=mergeStories(stories,[candidate('one','USDC regains peg')],start+60000);
  assert.equal(updated.find(s=>s.url.endsWith('one')).revised,start+60000);
  assert.equal(updated.length,3);
  assert.equal(mergeStories(stories,[],start+8*86400000).length,0);
});
test('stale, pre-publication, future, missing and regressing observations preserve the baseline',()=>{
  const [s]=mergeStories([],[candidate('one','USDC depegs')],start);
  const first=observe(s,{usd:.98,last_updated_at:start/1000},start);
  assert.ok(Math.abs(first.first.value+2)<1e-8);
  for(const offset of [-1000000,-1000,60000]){
    const next=observe(first,{usd:.99,last_updated_at:(start+offset)/1000},start);
    assert.equal(next.available,false);assert.deepEqual(next.last,first.last);
  }
  assert.equal(observe(first,{},start+60000).available,false);
});
test('one server cycle serves concurrent readers, refreshes a specific story, and resumes its baseline',async()=>{
  let clock=start,price=2,failNews=false,newsCalls=0;
  const feed=async()=>({rows:[asset]});
  const read=async path=>{
    if(path.startsWith('/news?')){
      newsCalls++;if(failNews)throw Error('offline');
      return [{...article('one','USDC price recovers on Solana'),type:'news',related_coin_ids:['usd-coin'],posted_at:new Date(start-300000).toISOString(),source_name:'Example'}];
    }
    if(path.includes('/market_chart?'))return {prices:[[start-360000,1.5],[start-240000,1.6]]};
    return {'usd-coin':{usd:price,last_updated_at:clock/1000}};
  };
  const opts={feed,read,loadAssets:async()=>[asset],now:()=>clock};
  const watcher=createWatcher(opts);
  const [a,b]=await Promise.all([watcher.tick(),watcher.tick()]);assert.equal(a,b);assert.equal(newsCalls,2);
  const story=a.cards.coins.stories[0];assert.equal(story.first.value,2);assert.equal(story.anchor.price,1.5);
  price=3;clock+=60000;
  const resumed=createWatcher({...opts,initial:JSON.parse(JSON.stringify(a))});
  const update=await resumed.tick();
  assert.equal(update.cards.coins.stories[0].first.value,2);assert.equal(update.cards.coins.stories[0].last.value,3);
  assert.equal(newsCalls,2);
  failNews=true;clock+=300000;
  const outage=await resumed.tick();
  assert.equal(outage.cards.coins.partial,true);assert.equal(outage.cards.coins.stories[0].url,story.url);
});
test('discovery falls back to further card members when first-ranked assets have no matching reports',async()=>{
  const assets=['alpha','bravo','charlie','delta'].map(id=>({id,name:id,symbol:id.toUpperCase()}));
  const watcher=createWatcher({now:()=>start,feed:async()=>({rows:assets}),loadAssets:async()=>assets,read:async path=>{
    if(path.startsWith('/news?')){
      if(!path.includes('coin_id=delta&'))return [];
      return ['one','two','three'].map(id=>({...article(id,'Delta price climbs on Solana'),type:'news',source_name:'Example',related_coin_ids:['delta'],posted_at:new Date(start-2000).toISOString()}));
    }
    if(path.includes('market_chart'))return {prices:[]};
    return {delta:{usd:8,last_updated_at:start/1000}};
  }});
  const snapshot=await watcher.tick();
  assert.deepEqual(snapshot.cards.coins.stories.map(s=>s.coin),['delta','delta','delta']);
  assert.equal(snapshot.cards.coins.stories[0].anchor,null);
  assert.equal(snapshot.cards.pools.stories.length,0);
});

test('restoring the watch file cannot reauthorize quote reads for assets outside the current catalog',async()=>{
  const dropped={...article('outside','Bitcoin market news on Solana'),coin:'bitcoin',metric:'price',direct:true};
  const offChain={...article('off-chain','USDC activity on Ethereum'),coin:'usd-coin',metric:'price',direct:true};
  const kept={...article('inside','USDC recovers on Solana'),coin:'usd-coin',metric:'price',direct:true};
  const requests=[];
  const watcher=createWatcher({now:()=>start,initial:{discovered:start-60000,cards:{coins:{stories:[dropped,offChain,kept]}}},
    feed:async()=>assert.fail('not due'),loadAssets:async()=>[asset],read:async path=>{requests.push(path);return {};}});
  const result=await watcher.tick();
  assert.deepEqual(result.cards.coins.stories.map(s=>s.url),[kept.url]);
  assert.equal(requests.length,1);
  assert.match(requests[0],/^\/simple\/price\?ids=usd-coin&/);
});

test('an unavailable asset list keeps saved stories and their first observation, and reads only SOL',async()=>{
  let clock=start,listed=true;
  const requests=[];
  const watcher=createWatcher({now:()=>clock,feed:async()=>({rows:[asset]}),loadAssets:async()=>listed?[asset]:null,read:async path=>{
    requests.push(path);
    if(path.startsWith('/news?'))return [{...article('one','USDC price recovers on Solana'),type:'news',source_name:'Example',related_coin_ids:['usd-coin'],posted_at:new Date(start-300000).toISOString()}];
    if(path.includes('/market_chart?'))return {prices:[]};
    return {'usd-coin':{usd:1,last_updated_at:clock/1000}};
  }});
  const first=(await watcher.tick()).cards.coins.stories[0].first;
  listed=false;clock+=300000;requests.length=0;
  const during=await watcher.tick();
  assert.deepEqual(during.cards.coins.stories.map(s=>[s.url,s.available]),[['https://example.org/one',false]]);
  assert.equal(during.cards.coins.partial,true);
  assert.ok(requests.length && requests.every(path=>!path.includes('usd-coin')),requests.join(' '));
  listed=true;clock+=60000;
  assert.deepEqual((await watcher.tick()).cards.coins.stories[0].first,first);
});
