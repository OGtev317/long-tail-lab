import {mkdir,readFile,readdir,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pulseData} from '../web/pulse-data.js';
import {checkClaim,claimId,windows} from './claim-check.mjs';

const minute=60000, week=7*24*60*minute;
const complete = status => ['rose','fell','flat'].includes(status);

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
    return {id,version,status:record?.result.status || 'queued',next:entry.next,
      published:record?.inputs.startedAt, window:record?.result.window, articleTime:entry.story.time, before:record?.result.before,after:record?.result.after,
      retrying:entry.retrying};
  }
  function lookup(id,version){
    const entry=entries.get(id);
    if(!entry) return null;
    const number=version===null ? entry.versions.length : Number(version);
    if(!Number.isSafeInteger(number) || number<1 || number>entry.versions.length) return null;
    const record=entry.versions[number-1], previous=entry.versions[number-2];
    const correction=complete(previous?.result.status);
    return {...record,edition:number,latest:entry.versions.length,correction,
      ...(version===null?{next:entry.next,retrying:entry.retrying}:{})};
  }
  async function cycle(stories){
    const now=clock();
    for(const story of stories){
      const id=claimId(story);
      if(!id || entries.has(id)) continue;
      const close=windows(story.time).afterEnd*1000;
      const pending=now<close;
      const versions=pending?[await checkClaim(story,read,clock)]:[];
      await store(id,{story,versions,next:pending?close:now,retrying:false});
    }
    const due=[...entries].filter(([,e])=>e.next!==null && e.next<=now)
      .sort((a,b)=>a[1].next-b[1].next);
    // At most two reports per minute, including catch-up after a restart.
    for(const [id,entry] of due.slice(0,2)){
      if(now-entry.story.time>week && entry.versions.some(v=>v.result.status!=='pending')){
        await store(id,{...entry,next:null});continue;
      }
      const prior=entry.versions.at(-1);
      const lock=entry.versions.find(v=>v.result.pools.length===2)?.inputs.discovery;
      const record=await checkClaim(entry.story,read,clock,lock);
      const failed=Boolean(record.inputs.discovery?.error || record.inputs.charts.some(c=>c.error));
      const versions=[...entry.versions];
      // A temporary upstream failure cannot retract an already published observation.
      if(!(failed && complete(prior?.result.status)) &&
         (JSON.stringify(prior?.result)!==JSON.stringify(record.result) ||
          JSON.stringify(prior && pulseData(prior))!==JSON.stringify(pulseData(record)))) versions.push(record);
      const delay=complete(record.result.status)?360*minute:15*minute;
      await store(id,{...entry,versions,next:now+delay,retrying:failed});
    }
  }
  let running;
  return {summary,lookup,
    latestFinding(){
      let latest;
      for(const [id] of entries){
        const s=summary(id);
        if(complete(s.status) && (!latest || latest.published<s.published)) latest=s;
      }
      return latest;
    },
    tick(stories){
      if(!running) running=cycle(stories).finally(()=>{running=null;});
      return running;
    }};
}
