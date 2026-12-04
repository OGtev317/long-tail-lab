import {priceHistory} from './price-history.mjs';
import {marketNews,namesAsset,namesSolana,solanaAsset} from './coverage.mjs';

const views=['coins','movers','pools'];
const week=7*86400000;
const dollarCoins=new Set(['tether','usd-coin','dai','usds','paypal-usd']);
const metrics={price:'usd',volume:'usd_24h_vol',cap:'usd_market_cap',peg:'usd'};

function metricFor(title,asset){
  // Exchange-specific or protocol-level measures cannot be verified by an aggregate coin quote.
  const text=title.toLowerCase();
  if(!namesAsset(title,asset))return 'price';
  if(dollarCoins.has(asset.id) && /\b(?:peg|depeg|depegs|depegged)\b/.test(text))return 'peg';
  if(/\b(?:futures|options|dex|perp|spot|etf|pool|exchange)\b/.test(text))return 'price';
  if(/\b(?:trading volume|24.?hour volume)\b/.test(text))return 'volume';
  if(/\bmarket cap(?:italization)?\b/.test(text))return 'cap';
  return 'price';
}

export function mergeStories(old,candidates,now){
  const records=new Map(old.filter(s=>s.time>=now-week && s.direct).map(s=>[s.url,s]));
  for(const {article,asset} of candidates){
    if(!namesAsset(article.title,asset))continue;
    const prev=records.get(article.url);
    if(prev && prev.coin!==asset.id)continue;
    const metric=metricFor(article.title,asset);
    records.set(article.url,{...article,coin:asset.id,name:asset.name,metric,direct:true,
      anchor:prev?.time===article.time?prev.anchor:null,
      revised:prev && prev.title!==article.title?now:prev?.revised||null,
      first:prev?.metric===metric?prev.first:null,last:prev?.metric===metric?prev.last:null});
  }
  return [...records.values()].sort((a,b)=>b.time-a.time || a.url.localeCompare(b.url)).slice(0,3);
}

export function observe(story,quote,now){
  const time=quote?.last_updated_at*1000,raw=quote?.[metrics[story.metric]];
  const valid=Number.isSafeInteger(time) && time>=story.time && time<=now && now-time<=900000 &&
    Number.isFinite(raw) && raw>=0 && (!['peg','price'].includes(story.metric) || raw>0);
  if(!valid || (story.last && time<story.last.time))return {...story,available:false};
  const value=story.metric==='peg'?(raw-1)*100:raw;
  const point={time,value};
  return {...story,first:story.first||point,last:point,available:true};
}

// Only the server's scheduler performs upstream reads; every browser sees the same completed snapshot.
export function createWatcher({feed,read,loadAssets,save=async()=>{},now=Date.now,initial={cards:{}}}){
  let state=initial, running;
  async function cycle(){
    const stamp=now(),discover=!state.discovered || stamp-state.discovered>=300000;
    const next={...state,cards:structuredClone(state.cards)};
    // Without CoinGecko's list (null) nothing shows that a saved story left the scope, so it stays,
    // unrefreshed: this cycle reads only SOL.
    const catalog=await loadAssets();
    const allowed=new Map((catalog ?? []).map(asset=>[asset.id,asset]));
    allowed.set(solanaAsset.id,solanaAsset);
    for(const key of Object.keys(next.cards)){
      if(!views.includes(key)){delete next.cards[key];continue;}
      next.cards[key].stories=next.cards[key].stories.filter(story=>{
        if(!story.direct || !namesSolana(story.title))return false;
        if(!catalog)return true;
        const asset=allowed.get(story.coin);
        return asset && namesAsset(story.title,asset);
      });
    }
    if(discover){
      const lookups=new Map();
      const news=asset=>{
        if(!lookups.has(asset.id))lookups.set(asset.id,marketNews(asset,read,stamp));
        return lookups.get(asset.id);
      };
      await Promise.all(views.map(async view=>{
        const old=next.cards[view]?.stories||[];
        let partial=!catalog && view!=='pools',candidates=[];
        try{
          const assets=view==='pools'?[solanaAsset]:(await feed(view)).rows.map(row=>allowed.get(row.id)).filter(Boolean);
          for(let offset=0;offset<assets.length;offset+=3){
            const batch=assets.slice(offset,offset+3);
            const results=await Promise.allSettled(batch.map(async asset=>(await news(asset)).stories.map(article=>({article,asset}))));
            partial ||= results.some(b=>b.status==='rejected');
            candidates.push(...results.flatMap(b=>b.status==='fulfilled'?b.value:[]));
            if(mergeStories([],candidates,stamp).length===3)break;
          }
        }catch{partial=true;}
        next.cards[view]={partial,stories:mergeStories(old,candidates,stamp)};
      }));
      const history=new Map();
      await Promise.all(Object.values(next.cards).flatMap(card=>card.stories).map(async story=>{
        if(story.anchor || !allowed.has(story.coin) || !['peg','price'].includes(story.metric))return;
        const days=stamp-story.time<23*3600000?'1':'7';
        const key=story.coin+'|'+days;
        if(!history.has(key))history.set(key,priceHistory(story.coin,days,read,stamp));
        try{
          const series=await history.get(key);
          const point=series.points.findLast(([time])=>time<=story.time);
          if(point && story.time-point[0]<=(days==='1'?15:90)*60000){
            story.anchor={time:point[0],price:point[1],source:series.sources[0]};
          }
        }catch{/* Tracking can start from the first live observation when history is unavailable. */}
      }));
      next.discovered=stamp;
    }
    const stories=Object.values(next.cards).flatMap(card=>card.stories);
    const ids=[...new Set(stories.map(s=>s.coin).filter(id=>allowed.has(id)))].sort();
    const path='/simple/price?ids='+ids.join(',')+'&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_last_updated_at=true';
    let quotes={};
    if(ids.length){
      try{quotes=await read(path);}catch{/* Retain the previous dated observation when CoinGecko is unavailable. */}
    }
    const checked=now();
    for(const card of Object.values(next.cards))card.stories=card.stories.map(s=>observe(s,quotes?.[s.coin],checked));
    next.checked=checked;next.quotePath=path;
    await save(next);state=next;
    return next;
  }
  return {snapshot:()=>state,tick(){
    if(!running)running=cycle().finally(()=>{running=null;});
    return running;
  }};
}
