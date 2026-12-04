import test from 'node:test';
import assert from 'node:assert/strict';
import {createNewsWire} from '../src/news-wire.mjs';
import {windowLabel} from '../web/coverage.js';

test('visible readers share one check, see newer headlines and keep dated coverage after a failure',async()=>{
  let now=Date.UTC(2026,11,2,12),calls=0,reply=[];
  const article=(slug,published)=>({type:'news',title:'Solana '+slug,source_name:'Outlet',url:'https://example.org/'+slug,posted_at:new Date(published).toISOString(),related_coin_ids:['solana']});
  const read=async path=>{
    assert.match(path,/^\/news\?coin_id=solana&/);calls++;
    if(reply===null)throw Error('unavailable');
    return reply;
  };
  const wire=createNewsWire({read,loadAssets:async()=>[],now:()=>now});
  await wire.check();assert.equal(calls,0);
  const a=[],b=[];
  reply=[article('first',now)];
  const offA=wire.subscribe(s=>a.push(s)),offB=wire.subscribe(s=>b.push(s));
  await wire.check();
  assert.equal(calls,1);assert.deepEqual(a.at(-1),b.at(-1));
  now+=60000;reply=[article('second',now),{...article('first',now-60000),title:'Solana edited'}];
  await wire.check();
  const saved=a.at(-1);assert.deepEqual(saved.stories.map(s=>s.title),['Solana second','Solana edited']);
  assert.deepEqual(saved.stories[0].tags,['solana']);
  now+=60000;reply=null;await wire.check();
  assert.deepEqual(b.at(-1),{...saved,stale:true});
  offA();offB();now+=60000;await wire.check();assert.equal(calls,3);
});

test('the wire queries named ecosystem assets, keeps their headlines and prunes assets if scope is lost',async()=>{
  let now=Date.UTC(2026,11,2,12),assets=[{id:'jupiter-exchange-solana',name:'Jupiter',symbol:'JUP'}],state;
  const paths=[];
  const row={type:'news',title:'JUP volume rises on Solana',source_name:'Outlet',url:'https://example.org/jup',posted_at:new Date(now).toISOString(),related_coin_ids:['jupiter-exchange-solana','bitcoin']};
  const wire=createNewsWire({loadAssets:async()=>assets,now:()=>now,read:async path=>{
    paths.push(new URL(path,'https://example.org').searchParams.get('coin_id'));
    return [row,{...row,title:'Solana activity',url:'https://example.org/not-tagged'},
      {...row,title:'Bitcoin rises',url:'https://example.org/unrelated',related_coin_ids:['jupiter-exchange-solana']}];
  }});
  const stop=wire.subscribe(snapshot=>{state=snapshot;});
  await wire.check();
  assert.deepEqual(paths,['solana','jupiter-exchange-solana']);
  assert.deepEqual(state.stories.map(s=>[s.title,s.tags]),[[row.title,['jupiter-exchange-solana']]]);
  assets=[];now+=60000;await wire.check();
  assert.equal(paths.at(-1),'solana');
  assert.deepEqual(state.stories,[]);
  stop();
});

test('one wire refresh checks SOL and at most three additional ranked assets',async()=>{
  const now=Date.UTC(2026,11,2,12);
  const ids=['tether','usd-coin','solana','usds','chainlink','jupiter-exchange-solana'];
  const paths=[];
  const wire=createNewsWire({loadAssets:async()=>ids.map(id=>({id})),now:()=>now,read:async path=>{
    paths.push(new URL(path,'https://example.org').searchParams.get('coin_id'));
    return [];
  }});
  const stop=wire.subscribe(()=>{});
  await wire.check();
  assert.deepEqual(paths,['solana','tether','usd-coin','usds']);
  stop();
});
test('comparison windows identify both UTC dates across midnight',()=>{
  const t=Date.UTC(2026,11,2,23)/1000;
  assert.match(windowLabel(t,t+10800),/2 Dec 2026.*23:00.*3 Dec 2026.*02:00 UTC/);
});

test('an unavailable asset list keeps earlier ecosystem headlines, checks only SOL and reports a delay',async()=>{
  let now=Date.UTC(2026,11,2,12),listed=true,state;
  const jup={id:'jupiter-exchange-solana',name:'Jupiter',symbol:'JUP'},paths=[];
  const wire=createNewsWire({loadAssets:async()=>listed?[jup]:null,now:()=>now,read:async path=>{
    const id=new URL(path,'https://example.org').searchParams.get('coin_id');paths.push(id);
    return id===jup.id?[{type:'news',title:'JUP volume rises on Solana',source_name:'Outlet',url:'https://example.org/jup',posted_at:new Date(now).toISOString(),related_coin_ids:[jup.id]}]:[];
  }});
  const stop=wire.subscribe(snapshot=>{state=snapshot;});
  await wire.check();
  listed=false;now+=60000;await wire.check();
  assert.deepEqual(paths,['solana','jupiter-exchange-solana','solana']);
  assert.deepEqual(state.stories.map(s=>s.title),['JUP volume rises on Solana']);
  assert.equal(state.stale,true);
  stop();
});
