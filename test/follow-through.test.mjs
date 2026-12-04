// Follow-through: the usual range (the same hours on the previous seven days) and Vision's log
// of its own promised checks, including after a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkClaim,claimId,replay} from '../src/claim-check.mjs';
import {createClaimDesk} from '../src/claim-desk.mjs';
import {sampleRead,sampleMint} from '../src/sample.mjs';
import {citation,marketBrief} from '../web/market-brief.js';

const sol = 'So11111111111111111111111111111111111111112';
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const hour = 3600, day = 86400;
const noon = Date.UTC(2026,11,2,12);
const story = {coin:'solana',direct:true,title:'SOL story',url:'https://example.org/sol',time:noon+1,publisher:'Fixture'};
const close = noon/1000+4*hour; // the after-publication window closes at 16:00 UTC
const start = noon/1000-3*hour;  // the before window opens at 09:00 UTC

// Hourly USD volume for one pool at time t. On the story's day: 100 an hour before, 300 after,
// and a huge publication hour that must be excluded. On each earlier day d: 100 before and
// 100 + 10d after. The second pool trades half as much.
function volumeAt(t, overrides) {
  if (overrides.has(t)) return overrides.get(t);
  const d = Math.round((noon/1000 - Math.floor(t/day)*day - 12*hour) / day);
  const clock = t - Math.floor(t/day)*day;
  if (clock === 12*hour && d === 0) return 999999;
  if (clock >= 9*hour && clock < 12*hour) return 100;
  if (clock >= 13*hour && clock < 16*hour) return d === 0 ? 300 : 100+10*d;
  return 1;
}
function reader({overrides = new Map(), missing = new Set(), only} = {}) {
  return async path => {
    if (path.includes('/tokens/')) {
      const list = await sampleRead(path);
      return JSON.parse(JSON.stringify(list).replaceAll(sampleMint,sol).replaceAll('1'.repeat(31)+'3',usdc));
    }
    const params = new URLSearchParams(path.split('?')[1]), factor = path.includes('token=base') ? 2 : 1;
    const end = Number(params.get('before_timestamp'))+1, limit = Number(params.get('limit'));
    const rows = [];
    for (let t = end-limit*hour; t < end; t += hour) if (!missing.has(t) || (only && !path.includes(only))) rows.push([t,1,1,1,1,volumeAt(t,overrides)*factor]);
    return {meta:{base:{address:sol},quote:{address:usdc}},data:{attributes:{ohlcv_list:rows}}};
  };
}
const later = () => close*1000;

test('the usual range places the story hours among the same hours on the previous seven days', async () => {
  const {inputs,result} = await checkClaim(story, reader(), later);
  assert.deepEqual(replay(structuredClone(inputs)), result, 'replay reproduces it from the saved inputs');
  assert.equal(inputs.charts[0].path.match(/limit=(\d+)/)[1], '175');
  assert.deepEqual([result.before, result.after], [900, 2700], 'the publication hour is excluded');
  const {usual} = result;
  assert.equal(usual.status, 'measured');
  assert.equal(usual.complete, 7);
  assert.deepEqual(usual.days.map(d => d.after), [990,1080,1170,1260,1350,1440,1530]);
  assert.deepEqual(usual.after, {value:2700,min:990,median:1260,max:1530,higherThan:7,position:'above'});
  assert.deepEqual(usual.change, {value:1800,min:90,median:360,max:630,higherThan:7,position:'above'});
});

test('within, below and an even number of complete days are reported exactly', async () => {
  // Yesterday's after hours were busier than the story's: within the range, higher than six days.
  const busy = new Map([[close-3*hour-day,1000],[close-2*hour-day,1000],[close-hour-day,1000]]);
  let {result} = await checkClaim(story, reader({overrides:busy}), later);
  assert.equal(result.usual.after.position, 'within');
  assert.equal(result.usual.after.higherThan, 6);
  // One incomplete day leaves six: the median is the mean of the middle two.
  ({result} = await checkClaim(story, reader({missing:new Set([close-hour-2*day])}), later));
  assert.equal(result.usual.complete, 6);
  assert.deepEqual(result.usual.days[1], {daysBefore:2,before:null,after:null});
  assert.equal(result.usual.after.median, (1260+1350)/2);
  // A quiet story hour sits below every earlier day.
  const quiet = new Map([[close-3*hour,1],[close-2*hour,1],[close-hour,1]]);
  ({result} = await checkClaim(story, reader({overrides:quiet}), later));
  assert.equal(result.status, 'fell');
  assert.equal(result.usual.after.position, 'below');
});

test('an earlier day counts only when both pools have every hour, and the chart shows only the story hours', async () => {
  // The second pool alone misses an hour two days before: that day is left out.
  const {inputs,result} = await checkClaim(story, reader({missing:new Set([close-hour-2*day]), only:'token=quote'}), later);
  assert.equal(result.usual.complete, 6);
  assert.deepEqual(result.usual.days[1], {daysBefore:2,before:null,after:null});
  assert.deepEqual(replay(structuredClone(inputs)), result);
  const {pulseData} = await import('../web/pulse-data.js');
  const pulse = pulseData({inputs,result});
  assert.equal(pulse.hours.length, 6, 'the Market pulse draws the six measured hours, not the earlier days');
  assert.ok(pulse.hours.every(h => h.time >= start && h.time < close));
});

test('fewer than five complete earlier days withhold the usual range, not the measured change', async () => {
  const missing = new Set([1,2,3].map(d => close-hour-d*day));
  const {inputs,result} = await checkClaim(story, reader({missing}), later);
  assert.equal(result.status, 'rose');
  assert.deepEqual([result.usual.status, result.usual.complete], ['insufficient', 4]);
  assert.equal(result.usual.after, undefined);
  assert.deepEqual(replay(structuredClone(inputs)), result);
});

test('saved v2 evidence still replays exactly, without a usual range', async () => {
  const {inputs} = await checkClaim(story, reader(), later);
  const v2 = structuredClone(inputs);
  v2.formula = 'sol-usdc-volume-v2';
  for (const chart of v2.charts) chart.path = chart.path.replace('limit=175','limit=7');
  const result = replay(v2);
  assert.equal(result.status, 'rose');
  assert.equal(result.usual, undefined);
  assert.deepEqual([result.before, result.after], [900, 2700]);
});

test('the log records each promised check, ran on time or late after a restart, and the desk totals them', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'vision-promises-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  let now = noon+2000;
  const open = () => createClaimDesk({directory, read:reader(), clock:() => now});
  let desk = await open();
  const id = claimId(story);
  await desk.tick([story]);
  assert.deepEqual(desk.lookup(id, null).log, [{event:'scheduled', at:noon+2000, due:close*1000}]);
  now = close*1000+30000;
  await desk.tick([]);
  let summary = desk.summary(id);
  assert.deepEqual([summary.status, summary.checks, summary.late], ['rose', 1, 0]);
  assert.equal(summary.usual.after.position, 'above');
  assert.deepEqual(summary.lastCheck, {event:'checked', due:close*1000, ran:close*1000+30000, status:'rose', failed:false, edition:2});
  // The process stops; the next check comes due while it is down. After the restart it runs, late.
  const due = summary.next;
  now = due+10*60000;
  desk = await open();
  await desk.tick([]);
  summary = desk.summary(id);
  assert.deepEqual([summary.checks, summary.late], [2, 1]);
  assert.deepEqual(desk.promises(), {checks:2, late:1, following:1, next:now+360*60000});
  const log = desk.lookup(id, null).log;
  assert.deepEqual(log.map(e => e.event), ['scheduled','checked','checked']);
  assert.equal(log[2].ran-log[2].due, 10*60000);
});

test('a newer method is labeled a method update, not a correction of the observations', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'vision-method-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const {inputs} = await checkClaim(story, reader(), later);
  const v2 = structuredClone(inputs);
  v2.formula = 'sol-usdc-volume-v2';
  for (const chart of v2.charts) chart.path = chart.path.replace('limit=175','limit=7');
  const id = claimId(story);
  await writeFile(join(directory, id+'.json'), JSON.stringify({story, versions:[{inputs:v2, result:replay(v2)}], next:close*1000, retrying:false}));
  let now = close*1000+60000;
  const desk = await createClaimDesk({directory, read:reader(), clock:() => now});
  assert.deepEqual(desk.lookup(id, null).log, [], 'an entry saved before the log existed reads as empty');
  await desk.tick([]);
  const latest = desk.lookup(id, null);
  assert.deepEqual([latest.edition, latest.methodUpdate, latest.correction], [2, true, false]);
  assert.equal(latest.result.usual.status, 'measured');
  assert.equal(desk.lookup(id, '1').result.usual, undefined, 'the earlier edition keeps its method');
});

test('an early plan reaches disk before any outcome read and survives a restart and headline rotation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'vision-fixed-plan-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const id = claimId(story), end = close*1000;
  let now = end-1, firstClockCall = true, reads = 0, savedPlan;
  const observed = reader();
  const read = async path => {
    const entry = JSON.parse(await readFile(join(directory, id+'.json'), 'utf8'));
    assert.deepEqual(entry.plan, savedPlan, 'the commitment is on disk before the provider call');
    reads++;
    return observed(path);
  };
  // Cross the boundary between the first tick's scheduling calculation and any
  // later clock reads. The pending edition must still make no provider calls.
  let desk = await createClaimDesk({directory, read, clock:()=>firstClockCall ? (firstClockCall=false,now) : end});
  await desk.tick([story]);
  savedPlan = desk.lookup(id,null).inputs.plan;
  assert.deepEqual([savedPlan.market,savedPlan.scheduledAt,savedPlan.firstDue,savedPlan.scheduledBeforeClose],
    ['SOL/USDC',end-1,end,true]);
  assert.equal(reads, 0);
  now = end + 3*60_000;
  desk = await createClaimDesk({directory, read, clock:()=>now});
  assert.deepEqual(desk.followed().map(({claim})=>claim.id), [id]);
  await desk.tick([]);
  const report = desk.lookup(id,null);
  assert.equal(reads, 3);
  assert.deepEqual(report.inputs.plan, savedPlan);
  assert.deepEqual(replay(report.inputs), report.result);
  assert.equal(desk.followed()[0].claim.late, 1);
  const changed = structuredClone(report.inputs);
  changed.plan.window.beforeStart--;
  assert.throws(()=>replay(changed), /does not match the saved plan/);
});

test('a story discovered after its window closes is marked retrospective and queued stories age out', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'vision-closed-plan-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  let now = noon+60_000, reads = 0;
  const observed = reader();
  const desk = await createClaimDesk({directory, read: path=>{reads++;return observed(path);}, clock:()=>now});
  await desk.tick([story]);
  assert.equal(desk.summary(claimId(story)).status, 'pending');
  now = noon+7*day*1000+10_000;
  const recent = {...story,url:'https://example.org/late',time:now-5*hour*1000};
  const future = {...story,url:'https://example.org/future',time:now+1};
  await desk.tick([recent,future]);
  assert.equal(desk.summary(claimId(story)).next, null);
  assert.equal(desk.lookup(claimId(story),null).log.at(-1).event, 'closed');
  assert.equal(desk.summary(claimId(future)), null);
  assert.deepEqual(desk.followed().map(({claim})=>[claim.id,claim.plan.scheduledBeforeClose,claim.plan.firstDue]),
    [[claimId(recent),false,now]]);
  assert.equal(reads, 3, 'only the retrospective story used the provider');
});

test('the shareable market brief uses the measured scope, usual range, concentration and source', async () => {
  // The figures Vision derived for a real follow-up on 2026-12-02, not CoinGecko's responses.
  const result={status:'rose',before:6491866.027036235,after:12769387.089954037,
    pools:[{name:'SOL / USDC',venue:'orca',change:6206446.701375157,shareOfGains:0.98867795729711},
      {name:'SOL / USDC',venue:'raydium',change:71074.3615426466,shareOfGains:0.01132204270288997}],
    usual:{status:'measured',complete:7,after:{position:'within',min:3883364.683596939,max:28084530.47401116}},
    window:{beforeStart:1796230800,beforeEnd:1796241600,afterStart:1796245200,afterEnd:1796256000}};
  const inputs={story:{title:'Solana tops blockchain app revenue with $85.75 million, surpasses Hyperliquid',publisher:'COINTURK NEWS'}};
  const brief=marketBrief(result);
  assert.match(brief.movement,/\$6\.49M to \$12\.77M across two sampled SOL\/USDC pools/);
  assert.match(brief.notes[0],/within the same-hours range from 7 prior days \(\$3\.88M–\$28\.08M\)/);
  assert.match(brief.notes[1],/98\.9% of the volume gains in the two pools/);
  const text=citation({...result,story:inputs.story,version:2});
  assert.match(text,/edition 2/);
  assert.match(text,/Before: 2 Dec 2026.*UTC/);
  assert.match(text,/After: 2 Dec 2026.*UTC/);
  assert.match(text,/Data provided by CoinGecko · https:\/\/www\.coingecko\.com\/en\/api/);
  assert.equal(citation({...result,status:'insufficient'}),'');
  assert.match(marketBrief({...result,market:null}).movement,/two sampled Solana pools/);
  assert.match(marketBrief({...result,usual:{status:'insufficient',complete:4}}).notes[0],/4 of 7 available/);
});
