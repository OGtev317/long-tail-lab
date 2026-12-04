import {mkdir,readFile,readdir,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pulseData} from '../web/pulse-data.js';
import {checkClaim,checkPlan,claimId} from './claim-check.mjs';

const minute=60000, week=7*24*60*minute;
const complete = status => ['rose','fell','flat'].includes(status);
// Vision's log of its own promises: when each check was due, when it ran and what it found.
// A check that runs more than two minutes after it was due is recorded as late, for example
// after a restart; the log keeps the newest entries.
const onTime=2*minute, logLimit=40;
const logged=(entry,item)=>[...(entry.log ?? []),item].slice(-logLimit);
const checksOf=entry=>(entry.log ?? []).filter(e=>e.event==='checked');

// A file per article revision. A completed report pins its original pool selection for future checks.
export async function createClaimDesk({directory,read,clock=Date.now}) {
  await mkdir(directory,{recursive:true});
  const entries=new Map();
  for(const file of await readdir(directory)){
    if(!/^[a-f0-9]{64}\.json$/.test(file)) continue;
    const entry=JSON.parse(await readFile(join(directory,file),'utf8'));
    entries.set(file.slice(0,-5),entry);
  }
  async function store(id,entry){
    const file=join(directory,id+'.json'),temp=file+'.'+process.pid+'.tmp';
    await writeFile(temp,JSON.stringify(entry));
    await rename(temp,file);
    entries.set(id,entry);
  }
  function summary(id){
    const entry=entries.get(id);
    if(!entry) return null;
    const version=entry.versions.length, record=entry.versions.at(-1);
    const checks=checksOf(entry);
    return {id,version,status:record?.result.status || 'queued',next:entry.next,
      published:record?.inputs.startedAt, window:record?.result.window, articleTime:entry.story.time, before:record?.result.before,after:record?.result.after,
      plan:entry.plan,
      retrying:entry.retrying,usual:record?.result.usual,checks:checks.length,late:checks.filter(e=>e.ran-e.due>onTime).length,
      lastCheck:checks.at(-1) ?? null};
  }
  function lookup(id,version){
    const entry=entries.get(id);
    if(!entry) return null;
    const number=version===null ? entry.versions.length : Number(version);
    if(!Number.isSafeInteger(number) || number<1 || number>entry.versions.length) return null;
    const record=entry.versions[number-1], previous=entry.versions[number-2];
    // A new edition after a complete one is a correction when the method is the same, and a
    // method update when a newer formula (such as the usual range) produced it.
    const sameMethod=previous?.inputs.formula===record.inputs.formula;
    const correction=complete(previous?.result.status) && sameMethod;
    const methodUpdate=complete(previous?.result.status) && !sameMethod;
    return {...record,edition:number,latest:entry.versions.length,correction,methodUpdate,log:entry.log ?? [],
      ...(version===null?{next:entry.next,retrying:entry.retrying}:{})};
  }
  async function cycle(stories){
    const now=clock();
    for(const story of stories){
      const id=claimId(story);
      if(!id || entries.has(id) || !Number.isSafeInteger(story.time) || story.time>now || now-story.time>=week) continue;
      const plan=checkPlan(story,now);
      // This pending edition uses the scheduling timestamp even if the real clock
      // crosses the window boundary before the plan reaches disk.
      const versions=plan.scheduledBeforeClose?[await checkClaim(story,read,()=>now,undefined,plan)]:[];
      const next=plan.firstDue;
      await store(id,{story,plan,versions,next,retrying:false,log:[{event:'scheduled',at:now,due:next}]});
    }
    const due=[...entries].filter(([,e])=>e.next!==null && e.next<=now)
      .sort((a,b)=>a[1].next-b[1].next);
    // At most two reports per minute, including catch-up after a restart.
    for(const [id,entry] of due.slice(0,2)){
      const ran=clock();
      if(ran-entry.story.time>=week){
        await store(id,{...entry,next:null,retrying:false,log:logged(entry,{event:'closed',at:ran})});continue;
      }
      const prior=entry.versions.at(-1);
      const lock=entry.versions.find(v=>v.result.pools.length===2)?.inputs.discovery;
      let record;
      try {
        record=await checkClaim(entry.story,read,clock,lock,entry.plan);
      } catch {
        // A story that cannot be checked, such as one whose saved plan names a formula this
        // version does not run, is logged and tried again later. It never holds up the other
        // stories: the cycle stops at an error, and this story would stay first in line.
        const item={event:'checked',due:entry.next,ran,status:'error',failed:false,edition:entry.versions.length};
        await store(id,{...entry,next:clock()+15*minute,retrying:true,log:logged(entry,item)});
        continue;
      }
      const failed=Boolean(record.inputs.discovery?.error || record.inputs.charts.some(c=>c.error));
      const versions=[...entry.versions];
      // A temporary upstream failure cannot retract an already published observation.
      if(!(failed && complete(prior?.result.status)) &&
         (JSON.stringify(prior?.result)!==JSON.stringify(record.result) ||
          JSON.stringify(prior && pulseData(prior))!==JSON.stringify(pulseData(record)))) versions.push(record);
      const delay=complete(record.result.status)?360*minute:15*minute;
      const item={event:'checked',due:entry.next,ran,status:record.result.status,failed,edition:versions.length};
      await store(id,{...entry,versions,next:clock()+delay,retrying:failed,log:logged(entry,item)});
    }
  }
  let running;
  return {summary,lookup,
    followed(){
      return [...entries].filter(([,entry])=>entry.next!==null)
        .sort((a,b)=>b[1].story.time-a[1].story.time).slice(0,6)
        .map(([id,{story:{title,url,time,publisher}}])=>({title,url,time,publisher,claim:summary(id)}));
    },
    // Across every story Vision follows: how many checks it ran, how many ran late, and the next one due.
    promises(){
      let checks=0,late=0,following=0,next=null;
      for(const entry of entries.values()){
        for(const check of checksOf(entry)){checks++;if(check.ran-check.due>onTime)late++;}
        if(entry.next!==null){following++;if(next===null || entry.next<next)next=entry.next;}
      }
      return {checks,late,following,next};
    },
    latestFinding(){
      let latest;
      for(const [id] of entries){
        const s=summary(id);
        if(complete(s.status) && (!latest || latest.published<s.published)) latest=s;
      }
      if (!latest) return null;
      const entry=entries.get(latest.id), {title,publisher}=entry.story;
      const {inputs,result}=entry.versions[latest.version-1];
      const pools=result.pools.map(({name,venue,change,shareOfGains})=>({name,venue,change,shareOfGains}));
      return {...latest,story:{title,publisher},pools,market:inputs.formula==='solana-pool-volume-v1'?null:'SOL/USDC'};
    },
    tick(stories){
      if(!running) running=cycle(stories).finally(()=>{running=null;});
      return running;
    }};
}
