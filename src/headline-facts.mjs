import {createHash} from 'node:crypto';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {namesAsset,namesSolana,solanaAsset} from './coverage.mjs';

const minute=60000,hour=60*minute,week=168*hour;
const publicationTolerance=10*minute;
const version='headline-market-v2';
const metrics={price:['prices','USD price'],volume:['total_volumes','rolling 24-hour USD trading volume'],
  cap:['market_caps','USD market cap']};
const windows=new Map([
  ['1h',1],['1 hour',1],['an hour',1],['the past hour',1],['the last hour',1],
  ['24h',24],['24 hours',24],['a day',24],['the last day',24],['the past day',24],
  ['7d',168],['7 days',168],['a week',168],['the last week',168],['the past week',168]
]);
const directions={up:1,jumps:1,jumped:1,rises:1,rose:1,gains:1,gained:1,surges:1,surged:1,
  climbs:1,climbed:1,rallies:1,rallied:1,down:-1,drops:-1,dropped:-1,falls:-1,fell:-1,
  slips:-1,slipped:-1,sinks:-1,sank:-1,dips:-1,dipped:-1,declines:-1,declined:-1};
const move=new RegExp('^(.+?)\\s+('+Object.keys(directions).join('|')+
  ')\\s+(?:by\\s+)?([+-]?)([0-9]{1,4})(?:\\.([0-9]{1,3}))?\\s*%(.*)$','iu');
const qualifier=/^\s+(?:in|over)\s+(.+)$/i;
const level=/^(.+?)\s+(?:hits|reaches|trades at|stands at|is at)\s+\$((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,12}))(?:\.([0-9]{1,8}))?\s*([kmbt]?)$/iu;
const scale={k:1e3,m:1e6,b:1e9,t:1e12};

function isAssetSubject(subject,{id,name,symbol}){
  return subject===symbol || (symbol && subject==='$'+symbol) ||
    [id,name].some(term=>term?.toLowerCase()===subject.toLowerCase());
}

function measureClaim(clause){
  const change=clause.match(move);
  if(change){
    const [,subject,verb,sign,whole,fraction='',tail]=change;
    const direction=directions[verb.toLowerCase()];
    const comparison=tail.match(qualifier);
    const hours=tail.trim()?windows.get(comparison?.[1].trim().toLowerCase()):24;
    const stated=direction*Number(fraction?whole+'.'+fraction:whole);
    if(!hours || !stated || (sign && sign!==(direction===1?'+':'-')))return null;
    return {subject,hours,assumed:!tail.trim(),stated,tolerance:0.5*10**-fraction.length};
  }
  const amount=clause.match(level);
  if(!amount)return null;
  const [,subject,whole,fraction='',suffix]=amount;
  const multiplier=scale[suffix.toLowerCase()]??1;
  const stated=Number(whole.replace(/,/g,'')+(fraction?'.'+fraction:''))*multiplier;
  if(!Number.isFinite(stated) || stated<=0 || stated>Number.MAX_SAFE_INTEGER)return null;
  return {subject,hours:0,assumed:true,stated,tolerance:0.5*10**-fraction.length*multiplier};
}

// Whole, directly attributed clauses only. Everything outside this grammar remains unassessed.
export function headlineClaims(title,assets){
  const claims=[],unassessed=[];
  for(const part of title.split(/\s+(?:as|amid|while|after|and|but)\s+|\s*;\s*/i)){
    const clause=part.trim().replace(/\.$/,'');
    if(!clause)continue;
    const parsed=measureClaim(clause);
    if(!parsed || title.includes('?') || claims.length>=4){
      unassessed.push(part);
      continue;
    }
    const {subject,...measure}=parsed;
    const metric=/(?:^|\s)(market cap(?:italization)?|(?:trading )?volume|price)$/i.exec(subject);
    const assetName=(metric?subject.slice(0,metric.index):subject).replace(/['’]s$/i,'').trim();
    const matching=assets.filter(asset=>isAssetSubject(assetName,asset));
    if(matching.length!==1){
      unassessed.push(part);
      continue;
    }
    const field=metric?.[1].toLowerCase();
    const kind=field?.startsWith('market cap')?'cap':field?.endsWith('volume')?'volume':'price';
    claims.push({clause,coin:matching[0].id,metric:kind,...measure});
  }
  return {claims,unassessed};
}

export function selectHeadline(params,wire,tracked,now=Date.now()){
  const url=params.get('url'),title=params.get('title'),time=Number(params.get('time'));
  if(!url || !title || title.length>600 || !Number.isSafeInteger(time) || time<=0 || time>now ||
    time<now-week || !namesSolana(title))return null;
  const same=story=>story.url===url && story.title===title && story.time===time;
  const wireStory=wire.find(same),observed=tracked.filter(s=>s.direct && same(s));
  const tags=[...new Set([...(wireStory?.tags??[]),...observed.map(s=>s.coin)])];
  if(!tags.length)return null;
  return {url,title,time,tags};
}

export function eligibleHeadlineAssets(story,catalog){
  return [solanaAsset,...(catalog??[]).filter(asset=>asset.id!==solanaAsset.id)]
    .filter(asset=>story.tags.includes(asset.id) && namesAsset(story.title,asset))
    .sort((a,b)=>a.id.localeCompare(b.id));
}

function observations(rows){
  if(!Array.isArray(rows))return [];
  const points=new Map();
  for(const row of rows){
    if(!Array.isArray(row))continue;
    const [time,value]=row;
    if(!Number.isSafeInteger(time) || !Number.isFinite(value) || value<=0)continue;
    if(points.has(time) && points.get(time)!==value)return [];
    points.set(time,value);
  }
  return [...points].sort(([a],[b])=>a-b);
}

function compare(claim,series,time,source){
  const [key,label]=metrics[claim.metric];
  const points=observations(series?.[key]);
  const end=points.findLast(([stamp])=>stamp<=time);
  const base={...claim,label,source};
  if(!end)return {...base,status:'unavailable'};
  if(time-end[0]>publicationTolerance)return {...base,status:'unavailable',reason:'stale-publication',
    latestSample:end[0],publicationTolerance};
  const anchor=end[0]-claim.hours*hour;
  const start=claim.hours?points.findLast(([stamp])=>stamp<=anchor):null;
  if(claim.hours && (!start || anchor-start[0]>5*minute))return {...base,status:'unavailable'};
  const observed=start?(end[1]/start[1]-1)*100:end[1];
  if(!Number.isFinite(observed))return {...base,status:'unavailable'};
  const difference=Math.abs(observed-claim.stated);
  const roundingError=Number.EPSILON*100*Math.max(1,Math.abs(observed));
  const sameSign=Math.sign(observed)===Math.sign(claim.stated);
  const status=sameSign && difference<=claim.tolerance+roundingError?'matches':'differs';
  return {...base,status,observed,start,end};
}

async function measure(story,parsed,read){
  const groups=new Map();
  for(const claim of parsed.claims){
    if(!groups.has(claim.coin))groups.set(claim.coin,[]);
    groups.get(claim.coin).push(claim);
  }
  const reports=await Promise.all([...groups].map(async ([coin,claims])=>{
    const lookback=Math.max(...claims.map(claim=>claim.hours));
    const from=Math.floor((story.time-(lookback+2)*hour)/1000);
    const to=Math.floor(story.time/1000);
    const source='/coins/'+coin+'/market_chart/range?vs_currency=usd&from='+from+'&to='+to+'&interval=hourly&precision=full';
    const response=await read(source).catch(()=>null);
    return claims.map(claim=>compare(claim,response,story.time,source));
  }));
  return {checks:reports.flat(),unassessed:parsed.unassessed};
}

export function createHeadlineFacts({directory,read,clock=Date.now}){
  const pending=new Map(),retry=new Map(),background=new Map();
  async function restoreOrMeasure(file,story,parsed){
    try{return JSON.parse(await readFile(file,'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;}
    const report={...await measure(story,parsed,read),retrieved:clock()};
    if(report.checks.some(check=>check.status==='unavailable')){
      if(retry.size>=80)retry.delete(retry.keys().next().value);
      retry.set(file,{report,expires:clock()+60000});
      return report;
    }
    await mkdir(directory,{recursive:true});
    const temp=file+'.'+process.pid+'.tmp';
    await writeFile(temp,JSON.stringify(report));await rename(temp,file);
    return report;
  }
  function description(asset){
    const id=asset.id;
    const prior=background.get(id);
    if(prior?.expires>clock())return prior.promise;
    const path='/coins/'+id+'?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false';
    const entry={expires:clock()+6*hour};
    entry.promise=read(path).then(data=>{
      if(data?.id!==id || typeof data.description?.en!=='string')return null;
      const text=data.description.en.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').replace(/\s+([.,!?;:])/g,'$1').trim();
      if(!text)return null;
      const excerpt=text.length>280?text.slice(0,280).replace(/\s+\S*$/,'')+'…':text;
      return {name:asset.name,excerpt,url:'https://www.coingecko.com/en/coins/'+id};
    }).catch(()=>{entry.expires=clock()+60000;return null;});
    if(background.size>=101)background.delete(background.keys().next().value);
    background.set(id,entry);
    return entry.promise;
  }
  return async function get(story,assets){
    const parsed=headlineClaims(story.title,assets);
    const first=assets.find(asset=>asset.id===parsed.claims[0]?.coin)??assets[0];
    const id=createHash('sha256').update(JSON.stringify([version,story.url,story.title,story.time,assets])).digest('hex');
    const file=join(directory,id+'.json');
    const prior=retry.get(file);
    let current=pending.get(file);
    if(!current && !(prior?.expires>clock())){
      retry.delete(file);
      current=restoreOrMeasure(file,story,parsed).finally(()=>pending.delete(file));
      pending.set(file,current);
    }
    const [report,about]=await Promise.all([current??prior.report,first?description(first):null]);
    return {...report,about};
  };
}
