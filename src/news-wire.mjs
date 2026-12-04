import {marketNews,solanaAsset} from './coverage.mjs';

// One source check serves all connected news readers; reconnecting replays the latest snapshot.
export function createNewsWire({read,loadAssets,now=Date.now}){
  const listeners=new Set();
  let state={stories:[],checked:null,stale:false},lastAttempt=-Infinity,running;
  async function check(){
    if(running || !listeners.size || now()-lastAttempt<60000)return running;
    lastAttempt=now();
    running=(async()=>{
      try{
        // Without CoinGecko's list (null), earlier headlines stay, only SOL is checked and the feed reports a delay.
        const catalog=await loadAssets();
        const ecosystem=(catalog ?? []).filter(asset=>asset.id!==solanaAsset.id);
        const allowed=new Set([solanaAsset.id,...ecosystem.map(asset=>asset.id)]);
        const time=now(),records=new Map();
        for(const story of state.stories){
          const tags=catalog ? story.tags.filter(id=>allowed.has(id)) : story.tags;
          if(tags.length && time-story.time<=7*86400000)records.set(story.url,{...story,tags});
        }
        const checks=await Promise.allSettled([solanaAsset,...ecosystem.slice(0,3)].map(asset=>marketNews(asset,read,time)));
        for(const check of checks){
          if(check.status!=='fulfilled')continue;
          const {coin,stories}=check.value;
          for(const story of stories){
            const prior=records.get(story.url);
            const tags=prior?.time===story.time && prior.title===story.title ? [...new Set([...prior.tags,coin])] : [coin];
            records.set(story.url,{...story,tags});
          }
        }
        state={checked:checks.some(r=>r.status==='fulfilled')?now():state.checked,
          stale:!catalog || checks.some(r=>r.status==='rejected'),
          stories:[...records.values()].sort((a,b)=>b.time-a.time || a.url.localeCompare(b.url)).slice(0,80)};
      }catch{state={...state,stale:true};}
      for(const notify of listeners)notify(state);
    })();
    try{await running;}finally{running=null;}
  }
  return {check,snapshot:()=>state,subscribe(notify){
    listeners.add(notify);notify(state);void check();
    return ()=>listeners.delete(notify);
  }};
}
