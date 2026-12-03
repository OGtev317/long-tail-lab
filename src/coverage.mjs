function articleImage(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url=new URL(value);
  const cdn=url.origin==='https://assets.coingecko.com' || url.origin==='https://coin-images.coingecko.com';
  return cdn && !url.username && !url.password && /^\/(articles|posts)\/images\//.test(url.pathname) ? url.href : null;
}

export async function marketNews(coin,read,now=Date.now()) {
  if(typeof coin!=='string' || !/^[a-z0-9][a-z0-9-]{0,90}$/.test(coin)) throw RangeError('Choose a valid CoinGecko coin ID.');
  const path='/news?coin_id='+coin+'&language=en&type=news&per_page=10';
  const stories=parseNews(await read(path),now,coin);
  return {coin,title:'Recent coverage · '+coin,stories,sources:[path],retrieved:new Date(now).toISOString()};
}

export const wirePath='/news?language=en&type=news&per_page=20';
export function parseNews(data,now,coin){
  if(!Array.isArray(data))throw Error('CoinGecko returned an unreadable news list.');
  const stories=[], seen=new Set();
  for(const row of data){
    if(row?.type!=='news' || (coin && (!Array.isArray(row.related_coin_ids) || !row.related_coin_ids.includes(coin))))continue;
    if(typeof row.title!=='string' || !row.title.trim() || typeof row.source_name!=='string' || !row.source_name.trim())continue;
    const time=Date.parse(row.posted_at);
    if(!Number.isFinite(time) || time>now || time<now-7*86400000)continue;
    let url;
    try{url=new URL(row.url);}catch{continue;}
    if(url.protocol!=='https:' || url.username || url.password)continue;
    url.hash='';
    if(seen.has(url.href))continue;
    seen.add(url.href);stories.push({title:row.title.trim(),publisher:row.source_name.trim(),time,url:url.href,image:articleImage(row.image),...(!coin?{tags:Array.isArray(row.related_coin_ids)?row.related_coin_ids.filter(id=>typeof id==='string'):[]}: {})});
  }
  stories.sort((a,b)=>b.time-a.time);
  return stories;
}
