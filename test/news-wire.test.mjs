import test from 'node:test';
import assert from 'node:assert/strict';
import {createNewsWire} from '../src/news-wire.mjs';
import {wirePath} from '../src/coverage.mjs';
import {windowLabel} from '../web/coverage.js';

test('visible readers share one check, see newer headlines and keep dated coverage after a failure',async()=>{
  let now=Date.UTC(2026,11,2,12),calls=0,reply=[];
  const article=(slug,published)=>({type:'news',title:slug,source_name:'Outlet',url:'https://example.org/'+slug,posted_at:new Date(published).toISOString(),related_coin_ids:['solana']});
  const wire=createNewsWire(async path=>{
    assert.equal(path,wirePath);calls++;
    if(reply===null)throw Error('unavailable');
    return reply;
  },()=>now);
  await wire.check();assert.equal(calls,0);
  const a=[],b=[];
  reply=[article('first',now)];
  const offA=wire.subscribe(s=>a.push(s)),offB=wire.subscribe(s=>b.push(s));
  await wire.check();
  assert.equal(calls,1);assert.deepEqual(a.at(-1),b.at(-1));
  now+=60000;reply=[article('second',now),{...article('first',now-60000),title:'edited'}];
  await wire.check();
  const saved=a.at(-1);assert.deepEqual(saved.stories.map(s=>s.title),['second','edited']);
  assert.deepEqual(saved.stories[0].tags,['solana']);
  now+=60000;reply=null;await wire.check();
  assert.deepEqual(b.at(-1),{...saved,stale:true});
  offA();offB();now+=60000;await wire.check();assert.equal(calls,3);
});
test('comparison windows identify both UTC dates across midnight',()=>{
  const t=Date.UTC(2026,11,2,23)/1000;
  assert.match(windowLabel(t,t+10800),/2 Dec 2026.*23:00.*3 Dec 2026.*02:00 UTC/);
});
