import {parseNews,wirePath} from './coverage.mjs';

// One source check serves all connected news readers; reconnecting replays the latest snapshot.
export function createNewsWire(read,now=Date.now){
  const listeners=new Set();
  let state={stories:[],checked:null,stale:false},lastAttempt=-Infinity,running;
  async function check(){
    if(running || !listeners.size || now()-lastAttempt<60000)return running;
    lastAttempt=now();
    running=(async()=>{
      try{
        const data=await read(wirePath),time=now();
        const incoming=parseNews(data,time);
        const records=new Map(state.stories.filter(s=>time-s.time<=7*86400000).map(s=>[s.url,s]));
        for(const story of incoming)records.set(story.url,story);
        state={checked:time,stale:false,stories:[...records.values()].sort((a,b)=>b.time-a.time || a.url.localeCompare(b.url)).slice(0,80)};
      }catch{state={...state,stale:true};}
      for(const notify of listeners)notify(state);
    })();
    try{await running;}finally{running=null;}
  }
  return {check,subscribe(notify){
    listeners.add(notify);notify(state);void check();
    return ()=>listeners.delete(notify);
  }};
}
