import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {solanaAsset} from '../src/coverage.mjs';
import {createHeadlineFacts,eligibleHeadlineAssets,headlineClaims,selectHeadline} from '../src/headline-facts.mjs';

const hour=3600000,time=1800000000000, url='https://example.com/sol-news';
const jup={id:'jupiter-exchange-solana',symbol:'JUP',name:'Jupiter'};
const btc={id:'bitcoin',symbol:'BTC',name:'Bitcoin'};
const headline=(title,tags=['solana'])=>({url,title,time,tags});
const inputs=(story)=>new URLSearchParams({url:story.url,title:story.title,time:story.time});

test('only the exact current news version and allowed, tagged Solana assets can be checked',()=>{
  const story=headline('JUP rises 8% as Solana gains 1%',['solana',jup.id,btc.id]);
  const wire=[story];
  assert.deepEqual(selectHeadline(inputs(story),wire,[],time),story);
  assert.deepEqual(eligibleHeadlineAssets(story,[jup,btc]).map(a=>a.id),[jup.id,'solana']);
  assert.deepEqual(eligibleHeadlineAssets(story,null),[solanaAsset]);
  assert.deepEqual(eligibleHeadlineAssets({...story,tags:['solana']},[jup]),[solanaAsset]);
  for(const modified of [{title:'Solana gains 2%'},{url:'https://other.example/'},{time:time-1}]){
    assert.equal(selectHeadline(inputs({...story,...modified}),wire,[],time),null);
  }
  assert.equal(selectHeadline(inputs(story),wire,[],time+8*24*hour),null);
  assert.equal(selectHeadline(inputs(story),wire,[],time-1),null);
  const tracked={...story,coin:jup.id,direct:true};
  assert.deepEqual(selectHeadline(inputs(story),[],[tracked],time).tags,[jup.id]);
  assert.equal(selectHeadline(inputs(story),[],[{...tracked,direct:false}],time),null);
});

test('extracts attributed facts with explicit windows and levels, leaving other headline claims unassessed',()=>{
  const title='SOL jumps 8% as ETF inflows surge and Jupiter’s volume drops 2.5% in 1 hour; SOL market cap reaches $80.5B';
  const output=headlineClaims(title,[solanaAsset,jup]);
  assert.deepEqual(output.claims.map(({coin,metric,stated,tolerance,hours,assumed})=>[coin,metric,stated,tolerance,hours,assumed]),[
    ['solana','price',8,0.5,24,true],
    [jup.id,'volume',-2.5,0.05,1,false],
    ['solana','cap',80.5e9,5e7,0,true]
  ]);
  assert.deepEqual(output.unassessed,['ETF inflows surge']);
  for(const title of [
    'Will SOL jump 8%?','SOL jumps 8% today','SOL jumps 8% since Monday',
    'SOL circulating supply rises 8%','SOL ETF inflows rise 8%','SOL futures volume rises 8%',
    'Analyst says SOL jumps 8%','SOL drops +8%','SOL rises 8% on Binance','SOL trading volume rises 8% in Q4',
    'BTC rises 8%','SOL leads with 8% market share'
  ])assert.equal(headlineClaims(title,[solanaAsset]).claims.length,0,title);
});

async function fixture(t,read){
  const directory=await mkdtemp(join(tmpdir(),'snarkbytes-headline-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  return {directory,read,clock:()=>time+hour};
}

test('the service uses pre-publication samples, labels discrepancies and shares derived results across restarts',async t=>{
  const story=headline('SOL jumps 8% as ETF inflows surge and SOL market cap rises 4.1% in 24 hours; SOL volume hits $10B');
  let charts=0,descriptions=0;
  const config=await fixture(t,async path=>{
    if(path.includes('/market_chart/range')){
      charts++;
      const query=new URLSearchParams(path.split('?')[1]);
      assert.equal(query.get('to'),String(time/1000));
      assert.equal(query.get('interval'),'hourly');
      const start=time-24*hour;
      return {prices:[[time+hour,250],[time,107.9],[start,100]],market_caps:[[start,1000],[time,1035]],
        total_volumes:[[time-1000,10e9]],privateFixture:'never cache me'};
    }
    descriptions++;
    return {id:'solana',description:{en:'Solana <b>background</b> from the provider.'}};
  });
  let get=createHeadlineFacts(config);
  const [one,two]=await Promise.all([get(story,[solanaAsset]),get(story,[solanaAsset])]);
  assert.deepEqual(one,two);
  assert.equal(charts,1);assert.equal(descriptions,1);
  assert.deepEqual(one.checks.map(x=>x.status),['matches','differs','matches']);
  assert.ok(Math.abs(one.checks[0].observed-7.9)<1e-9);
  assert.deepEqual(one.checks[0].end,[time,107.9]);
  assert.deepEqual(one.unassessed,['ETF inflows surge']);
  assert.equal(one.about.excerpt,'Solana background from the provider.');
  const [file]=await readdir(config.directory);
  const content=await readFile(join(config.directory,file),'utf8');
  assert.doesNotMatch(content,/privateFixture|description|background/);
  get=createHeadlineFacts(config);
  assert.deepEqual((await get(story,[solanaAsset])).checks,one.checks);
  assert.equal(charts,1);
  await get({...story,title:'SOL jumps 9%'},[solanaAsset]);
  assert.equal(charts,2);
});

test('gaps, conflicting samples, and provider failures withhold verdicts and expire for retry',async t=>{
  let clock=time+hour,calls=0;
  const story=headline('SOL climbs 8% in 1 hour');
  const config=await fixture(t,async path=>{
    if(!path.includes('/market_chart/range'))return null;
    calls++;
    if(calls===1)throw Error('rate limited');
    if(calls===2)return {prices:[[time-2*hour,100],[time,108]]};
    if(calls===3)return {prices:[[time-hour,100],[time,108],[time,107]]};
    if(calls===4)return {prices:[[time-4*hour,100],[time-3*hour,108]]};
    return {prices:[[time+1,999],[time-hour,100],[time,108]]};
  });
  const get=createHeadlineFacts({...config,clock:()=>clock});
  for(let i=0;i<4;i++){
    assert.equal((await get(story,[solanaAsset])).checks[0].status,'unavailable');
    assert.equal((await get(story,[solanaAsset])).checks[0].status,'unavailable');
    assert.equal(calls,i+1);
    assert.deepEqual(await readdir(config.directory),[]);
    clock+=60001;
  }
  assert.equal((await get(story,[solanaAsset])).checks[0].status,'matches');
  assert.equal(calls,5);
});

test('a stale pre-publication sample cannot issue a verdict even if a later sample matches',async t=>{
  const minute=60000,publication=Date.UTC(2026,11,3,22,54);
  const story={...headline('SOL jumps 8%'),time:publication};
  let stamp=publication-54*minute,clock=publication+hour;
  const config=await fixture(t,async path=>path.includes('/market_chart/range')?{
    prices:[[stamp-24*hour,100],[stamp,stamp===publication-54*minute?105.69:107.86],[publication+minute,108]]
  }:null);
  const get=createHeadlineFacts({...config,clock:()=>clock});
  const stale=(await get(story,[solanaAsset])).checks[0];
  assert.deepEqual([stale.status,stale.reason,stale.latestSample],['unavailable','stale-publication',stamp]);
  assert.equal(stale.observed,undefined);
  assert.deepEqual(await readdir(config.directory),[]);
  stamp=publication-10*minute-1;clock+=60001;
  assert.equal((await get(story,[solanaAsset])).checks[0].status,'unavailable');
  stamp=publication-10*minute;clock+=60001;
  const fresh=(await get(story,[solanaAsset])).checks[0];
  assert.equal(fresh.status,'matches');
  assert.equal(fresh.end[0],stamp);
  assert.ok(Math.abs(fresh.observed-7.86)<1e-9);
});
