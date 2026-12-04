import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptStories,chartSettled,factsView,feedArticles,liveStory,movesView,observationView,reactionView,revisedStory,tapeView,waiting} from '../app/desk-model.js';

const hour=3600000,now=Date.UTC(2026,11,3,14);
const story=(slug,time,tags=['solana'],title='Solana '+slug)=>({url:'https://example.org/'+slug,title,time,tags,publisher:'Outlet'});

test('the feed merges tracked observations into the same headline version only, newest first, per market',()=>{
  const a=story('a',now-hour),b=story('b',now-2*hour,['jupiter-exchange-solana']),c=story('c',now-3*hour,['tether']);
  const watch={cards:{coins:{stories:[{...a,coin:'solana',direct:true}]},pools:{stories:[{...b,title:'Old title',coin:'solana',direct:true}]}}};
  const wire={stories:[c,b,a]};
  const all=feedArticles({wire,watch,filter:'all'});
  assert.deepEqual(all.map(s=>s.url),[a.url,b.url,c.url]);
  assert.equal(all[0].direct,true,'tracked fields attach to the same version');
  assert.equal(all[1].title,b.title,'a different version keeps the wire headline');assert.equal(all[1].direct,undefined);
  assert.deepEqual(feedArticles({wire,watch,filter:'coins',rows:[{id:'tether'}]}).map(s=>s.url),[a.url,c.url]);
  assert.deepEqual(feedArticles({wire,watch,filter:'pools'}).map(s=>s.url),[a.url,b.url]);
});

test('new headlines wait only while the reader is in the list, and an unchanged feed keeps the same set',()=>{
  const first=[story('a',now)],second=[story('b',now+1),...first];
  const accepted=acceptStories(null,first);
  assert.deepEqual([...accepted],[first[0].url]);
  assert.equal(acceptStories(accepted,first),accepted,'no change, same Set');
  const held=acceptStories(accepted,second,{reading:true});
  assert.equal(held,accepted);assert.equal(waiting(held,second),1);
  assert.equal(acceptStories(accepted,second,{reading:true,force:true}).size,2);
  assert.equal(acceptStories(accepted,second).size,2,'not reading: everything shows');
  assert.equal(waiting(null,second),0);
});

test('a chart settles only when its window has closed with data and its evidence is in',()=>{
  const pool={market:{kind:'pool'},asset:{id:'solana'},candles:[{}],tape:{trades:[]},retrieved:10,until:10};
  assert.equal(chartSettled(pool),true);
  assert.equal(chartSettled({...pool,retrieved:9}),false);
  assert.equal(chartSettled({...pool,tape:null}),false);
  assert.equal(chartSettled({...pool,candles:[]}),false);
  const global={market:{kind:'global'},asset:{id:'tether'},points:[[1,1]],retrieved:10,until:10};
  assert.equal(chartSettled(global),true);
  assert.equal(chartSettled({...global,asset:{id:'solana'}}),false,'global SOL is a fallback and keeps trying for the pool');
});

const at=(time,value)=>[time,value];
test('the move panel labels open windows, missing samples and which side carried the change',()=>{
  const moves={before:{change:6,from:at(now-3*hour,100),to:at(now,106)},after:{change:-2,from:at(now,106),to:at(now+hour,104),closed:false},
    since:{change:-2,to:at(now+hour,104)},shareBefore:.75,lead:'before'};
  const view=movesView({moves,market:{kind:'pool'}});
  assert.equal(view.chip,'So far · 75% of the combined absolute price change was before publication');
  assert.equal(view.early,true);
  assert.deepEqual(view.rows.map(row=>row.slice(0,2)),[['3 hours before','+6.00%'],['After, so far','-2.00%'],['Since the story','-2.00%']]);
  assert.match(view.rows[0][2],/11:00–14:00 UTC/);
  const closed=movesView({moves:{...moves,after:{...moves.after,closed:true},lead:'flat',shareBefore:null,before:{change:null,from:null,to:null}},market:{kind:'global'}});
  assert.equal(closed.chip,'Little movement either side of the story');
  assert.equal(closed.rows[1][0],'3 hours after');assert.equal(closed.rows[0][1],'—');assert.equal(closed.rows[0][2],'samples missing');
  assert.match(closed.basis,/^Global price/);
  assert.equal(movesView({moves:null}),null);
});

test('the tape explains global charts, missing feeds and coverage, and links each trade',()=>{
  assert.match(tapeView({market:{kind:'global'}}).note,/no Solana pool chart/);
  assert.match(tapeView({market:{kind:'pool'},tape:null}).note,/unavailable/);
  assert.equal(tapeView({market:{kind:'pool'},tape:{minimum:50000,coverage:'none',trades:[]}}).note,' CoinGecko’s recent trade response does not reach this window.');
  const view=tapeView({publication:now,market:{kind:'pool',pool:'POOL'},tape:{minimum:50000,coverage:'unknown',trades:[
    {id:'solana_one',signature:'SIG',time:now-3*60000,usd:1.21e6,side:'buy',sol:8642.93},
    {id:'solana_two',signature:'SIG',time:now-3*60000,usd:60000,side:'sell',sol:420}]}});
  assert.match(view.note,/\$50K or more.*did not establish complete coverage/);
  assert.deepEqual(view.rows.map(row=>row.key),['solana_one','solana_two'],'swaps sharing a signature keep distinct keys');
  assert.deepEqual(view.rows[0],{key:'solana_one',time:'13:57:00',gap:'3 min before',side:'buy',trade:'Bought 8,642.9 SOL',value:'$1.21M',explorer:'https://explorer.solana.com/tx/SIG'});
  assert.equal(view.pool,'https://www.geckoterminal.com/solana/pools/POOL');
});

test('headline checks show their evidence, a stale sample withholds the verdict, and the rest stays unchecked',()=>{
  const view=factsView({checks:[
    {clause:'SOL jumps 8%',status:'matches',assumed:true,hours:24,observed:7.9,label:'USD price',start:[now-24*hour,100],end:[now,107.9],tolerance:.5,source:'/coins/solana/market_chart/range?x'},
    {clause:'SOL hits $200',status:'unavailable',reason:'stale-publication',latestSample:now-54*60000,publicationTolerance:600000,hours:0}],
    unassessed:['ETF inflows surge']});
  assert.equal(view.checks[0].label,'Matches this comparison');
  assert.equal(view.checks[0].note,'+7.9% in USD price · 24-hour comparison (window assumed).');
  assert.match(view.checks[0].evidence.threshold,/within 0.5 percentage points/);
  assert.match(view.checks[1].note,/^Latest pre-publication sample was .* A verdict needs a sample within 10 minutes of publication\.$/);
  assert.equal(view.checks[1].evidence,null);
  assert.equal(view.rest,'“ETF inflows surge”');
  assert.equal(factsView({checks:[],unassessed:['x']}).rest,'No supported numerical market claim found in this headline.');
  assert.equal(factsView({checks:view.checks.length?[{clause:'c',status:'differs',hours:1,observed:-1,label:'USD price',end:[now,1],tolerance:.5,source:'s'}]:[],unassessed:[]}).rest,null);
});

test('the reaction sentence follows the scheduled check, and a measured check links its edition',()=>{
  assert.equal(reactionView(null).link,null);
  assert.match(reactionView(null).sentence,/No SOL\/USDC pool-volume check/);
  const measured=reactionView({id:'abc',version:2,status:'rose',usual:{status:'measured',complete:7,after:{position:'within'}}});
  assert.match(measured.sentence,/was within its range for those UTC hours across 7 prior days/);
  assert.equal(measured.link,'/claim?id=abc&v=2');
  assert.match(reactionView({id:'abc',status:'pending',next:now}).sentence,/^SOL\/USDC volume check pending · Next check /);
  assert.equal(reactionView({id:'abc',status:'pending',next:now}).link,'/claim?id=abc');
  assert.equal(reactionView({id:'abc',status:'pending',next:null}).sentence,'The scheduled SOL/USDC volume check closed without enough data.');
});

test('observations report the price since the pre-publication sample and the first tracked value',()=>{
  const tracked={name:'Solana',metric:'price',coin:'solana',available:true,anchor:{price:100,time:now-hour},
    first:{time:now,value:104},last:{time:now+hour,value:106},claim:{id:'abc',status:'pending',next:now+2*hour}};
  const view=observationView(tracked,{checked:now+hour});
  assert.equal(view.lines[0],'Solana · Price context · $106');
  assert.ok(view.lines.includes('+6.00% in asset price since the pre-publication sample'));
  assert.ok(view.lines.some(line=>line.startsWith('First tracked: $104 at ') && line.endsWith('Change since tracking began: 1.92%.')));
  assert.equal(view.claim.link,'/claim?id=abc');assert.match(view.claim.question,/^Volume follow-up due /);
});

test('the selected headline is shown as the feed has it now, and only a revision replaces the selection',()=>{
  const claim={id:'abc',status:'pending',next:now+hour};
  const selected={...story('a',now),direct:true,coin:'solana',claim,last:{time:now,value:108}};
  const polled=[{...selected,last:{time:now+120000,value:112}}];
  assert.equal(liveStory(polled,selected).last.value,112,'a new observation shows without a new selection');
  assert.equal(revisedStory(polled,selected),null,'same headline and claim: no new selection, no new requests');
  const revised=[{...selected,title:'Solana a, updated'}];
  assert.equal(revisedStory(revised,selected).title,'Solana a, updated');
  assert.equal(liveStory(revised,selected),selected,'a revision is shown once it is selected');
  assert.equal(liveStory([],selected),selected,'a headline that left the feed stays on screen');
  assert.equal(liveStory(polled,null),null);
});
