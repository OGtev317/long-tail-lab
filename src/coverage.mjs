export const solanaAsset = Object.freeze({id:'solana',name:'Solana',symbol:'SOL'});
export const isCoinId = value => typeof value==='string' && /^[a-z0-9][a-z0-9-]{0,90}$/.test(value);

export function namesAsset(title,asset){
  const words=text=>' '+text.replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
  const headline=words(title);
  return [asset.id,asset.name].some(term=>term?.length>=2 && headline.toLowerCase().includes(words(term.toLowerCase()))) ||
    (asset.symbol?.length>=2 && headline.includes(words(asset.symbol.toUpperCase())));
}

export const namesSolana = title => typeof title==='string' && namesAsset(title,solanaAsset);

function articleImage(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url=new URL(value);
  const cdn=url.origin==='https://assets.coingecko.com' || url.origin==='https://coin-images.coingecko.com';
  return cdn && !url.username && !url.password && /^\/(articles|posts)\/images\//.test(url.pathname) ? url.href : null;
}

export async function marketNews(asset,read,now=Date.now()) {
  const coin=asset?.id;
  if(!isCoinId(coin)) throw RangeError('Choose a valid CoinGecko coin ID.');
  const path='/news?coin_id='+coin+'&language=en&type=news&per_page=10';
  const stories=parseNews(await read(path),now,asset);
  return {coin,title:'Recent coverage · '+coin,stories,sources:[path],retrieved:new Date(now).toISOString()};
}

function parseNews(data,now,asset){
  if(!Array.isArray(data))throw Error('CoinGecko returned an unreadable news list.');
  const stories=[], seen=new Set();
  for(const row of data){
    if(row?.type!=='news' || !Array.isArray(row.related_coin_ids) || !row.related_coin_ids.includes(asset.id))continue;
    if(!namesSolana(row.title) || !namesAsset(row.title,asset) || typeof row.source_name!=='string' || !row.source_name.trim())continue;
    const time=Date.parse(row.posted_at);
    if(!Number.isFinite(time) || time>now || time<now-7*86400000)continue;
    let url;
    try{url=new URL(row.url);}catch{continue;}
    if(url.protocol!=='https:' || url.username || url.password)continue;
    url.hash='';
    if(seen.has(url.href))continue;
    seen.add(url.href);stories.push({title:row.title.trim(),publisher:row.source_name.trim(),time,url:url.href,image:articleImage(row.image)});
  }
  stories.sort((a,b)=>b.time-a.time);
  return stories;
}
