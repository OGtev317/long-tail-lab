// The news desk's rules, without React or the DOM: which headlines show, when new ones wait,
// when a chart is final, and the wording of each panel. The components render these views.
export const minute=60000,hour=60*minute,step=5*minute;
export const marketFilters=[['coins','Solana ecosystem'],['movers','Ecosystem movers'],['pools','Solana pools']];

const timeOnly=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'});
const dayTime=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'});
const secondsOnly=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'UTC'});
const factTime=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
const factPercent=new Intl.NumberFormat('en-US',{maximumFractionDigits:5,signDisplay:'exceptZero'});
const factUsd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:10});

export const storyTime=ms=>new Date(ms).toLocaleString('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
export const hhmm=time=>timeOnly.format(time);
export const stamp=time=>dayTime.format(time)+' UTC';
export const price=(value,digits=6)=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:value>=1000?digits+1:digits});
export const compact=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2});
export const percent=value=>value===null?'—':(value>0?'+':'')+value.toFixed(2)+'%';
const amount=value=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:value>=100?1:3}):'—';
export function money(value,compactForm=false){
  if(!Number.isFinite(value))return 'Unavailable';
  return value.toLocaleString('en-US',{style:'currency',currency:'USD',notation:compactForm?'compact':'standard',
    ...(compactForm?{maximumFractionDigits:2}:{maximumSignificantDigits:6})});
}

export const sameVersion=(a,b)=>Boolean(a && b) && a.url===b.url && a.title===b.title && a.time===b.time;
// The selected headline as the feed has it now (fresh observations and follow-up status), and a
// newer edition of it if the publisher revised the headline.
export const liveStory=(stories,selected)=>selected?(stories.find(story=>sameVersion(story,selected)) ?? selected):null;
export function revisedStory(stories,selected){
  const latest=selected && stories.find(story=>story.url===selected.url);
  return latest && !sameVersion(latest,selected)?latest:null;
}
export const storyKey=story=>story?JSON.stringify([story.url,story.title,story.time]):null;
export const storyQuery=story=>new URLSearchParams({url:story.url,title:story.title,time:String(story.time)}).toString();

// Tracked stories for the chosen market merged with the live wire, newest first. A tracked
// observation attaches only to the same version of a headline.
export function feedArticles({wire,watch,filter='all',rows}){
  const tracked=new Map();
  for(const [key,card] of Object.entries(watch?.cards ?? {})){
    if(filter==='all' || key===filter)for(const story of card.stories)tracked.set(story.url,story);
  }
  const ids=filter==='pools'?['solana']:(rows ?? []).map(row=>row.id);
  const stories=new Map(tracked);
  for(const story of wire?.stories ?? []){
    const match=tracked.get(story.url);
    if(filter==='all' || match || story.tags.some(id=>ids.includes(id))){
      stories.set(story.url,sameVersion(match,story)?{...story,...match}:story);
    }
  }
  return [...stories.values()].sort((a,b)=>b.time-a.time || a.url.localeCompare(b.url));
}

// While the reader is scrolled into the list or working in it, new headlines wait behind a button.
// The same Set comes back when nothing changes, so a React state update is skipped.
export function acceptStories(accepted,stories,{reading=false,force=false}={}){
  const urls=stories.map(story=>story.url);
  const arrived=accepted?urls.some(url=>!accepted.has(url)):true;
  if(accepted?.size && reading && !force && arrived)return accepted;
  if(accepted && !arrived && accepted.size===urls.length)return accepted;
  return new Set(urls);
}
export const waiting=(accepted,stories)=>accepted?stories.filter(story=>!accepted.has(story.url)).length:0;
export const logoIds=story=>[...new Set([...(story.tags ?? []),...(story.coin?[story.coin]:[])])];

export function wireStatus({wire,connection,partial}){
  const state=connection==='reconnecting'?'Reconnecting':partial?'Update delayed':wire.checked?'Live':'Connecting';
  return state+(wire.checked?' · Last checked '+storyTime(wire.checked):'')+' · Checks every minute';
}

// A chart stops refreshing once its window has closed with data, and the tape (or a non-SOL asset's price) is in.
export function chartSettled(report){
  const series=report.candles ?? report.points;
  return Boolean(series?.length) && report.retrieved>=report.until &&
    (report.market.kind==='pool'?Boolean(report.tape):report.asset.id!=='solana');
}
export const pairLogoIds=report=>report.market.kind==='pool'?['solana','usd-coin']:[report.asset.id];
export const sourceLine=(report,delayed=false)=>(report.market.kind==='pool'?'Solana on-chain · 5-minute candles':'Global aggregate')+
  ' · Checked '+storyTime(report.retrieved)+(delayed?' · Update delayed':'');

export function candleText(candle){
  return hhmm(candle.time)+'–'+hhmm(candle.time+step)+' UTC · O '+price(candle.open)+' H '+price(candle.high)+
    ' L '+price(candle.low)+' C '+price(candle.close)+' · '+compact(candle.volume);
}
export const pointText=([time,value])=>stamp(time)+' · '+price(value);

// The move in the three hours before publication against the three hours after, and since.
export function movesView(report){
  const moves=report.moves;
  if(!moves)return null;
  const verdict={
    before:Math.round(moves.shareBefore*100)+'% of the combined absolute price change was before publication',
    after:Math.round((1-moves.shareBefore)*100)+'% of the combined absolute price change was after publication',
    flat:'Little movement either side of the story',
  }[moves.lead] ?? 'Not enough samples on both sides to compare';
  const span=(a,b)=>a && b?hhmm(a[0])+'–'+hhmm(b[0])+' UTC':'samples missing';
  return {
    chip:moves.lead && !moves.after.closed?'So far · '+verdict:verdict,
    early:moves.lead==='before',
    rows:[
      ['3 hours before',percent(moves.before.change),span(moves.before.from,moves.before.to)],
      [moves.after.closed?'3 hours after':'After, so far',percent(moves.after.change),span(moves.after.from,moves.after.to)],
      ['Since the story',percent(moves.since.change),moves.since.to?'to '+stamp(moves.since.to[0]):''],
    ],
    basis:(report.market.kind==='pool'?'SOL/USDC pool price on Solana, five-minute closes.':'Global price across all markets from CoinGecko.')+
      ' Under 0.25% combined counts as little movement. Price movement alone does not establish a cause.',
  };
}

// The largest trades within an hour of publication, from the charted SOL/USDC pool.
export function tapeView(report){
  if(report.market.kind!=='pool')return {note:'This story’s asset has no Solana pool chart, so its price above is the global aggregate. The scheduled SOL/USDC check, when there is one, covers trading on Solana.',rows:[]};
  const tape=report.tape;
  if(!tape)return {note:'The on-chain trade feed is unavailable right now.',rows:[]};
  const reach={partial:' CoinGecko’s recent trade feed covers only part of this window.',
    none:' CoinGecko’s recent trade response does not reach this window.',
    unknown:' The response did not establish complete coverage.'}[tape.coverage] ?? '';
  if(!tape.trades.length){
    return {note:(tape.coverage==='none'?'':'No trades of '+compact(tape.minimum)+' or more in the available part of the window.')+reach,rows:[]};
  }
  return {
    note:'Trades of '+compact(tape.minimum)+' or more returned for the pool within an hour of publication, largest first.'+reach,
    pool:'https://www.geckoterminal.com/solana/pools/'+report.market.pool,
    rows:tape.trades.map(trade=>{
      const gap=Math.round((trade.time-report.publication)/minute);
      return {key:trade.id ?? trade.signature+'|'+trade.time,time:secondsOnly.format(trade.time),
        gap:gap===0?'at publication':Math.abs(gap)+' min '+(gap<0?'before':'after'),
        side:trade.side,trade:(trade.side==='buy'?'Bought ':'Sold ')+amount(trade.sol)+' SOL',value:compact(trade.usd),
        explorer:'https://explorer.solana.com/tx/'+trade.signature};
    }),
  };
}

const verdicts={matches:'Matches',differs:'Doesn’t match our data',unavailable:'Can’t check'};
const factStamp=time=>factTime.format(time)+' UTC';
// Each checked claim, its evidence, and what the headline says that market data cannot check.
export function factsView(facts){
  const checks=facts.checks.map(check=>{
    const scope=!check.hours?'pre-publication snapshot':check.assumed?'24-hour comparison (window assumed)':check.hours+'-hour comparison';
    const label=check.assumed && check.status==='matches'?'Matches this comparison':verdicts[check.status];
    if(check.status==='unavailable'){
      const note=check.reason==='stale-publication'?'Latest pre-publication sample was '+factStamp(check.latestSample)+
        '. A verdict needs a sample within '+check.publicationTolerance/60000+' minutes of publication.':
        'Too few comparable CoinGecko samples for the '+scope+'.';
      return {label,clause:check.clause,note,evidence:null};
    }
    const value=check.hours?factPercent.format(check.observed)+'% in '+check.label:check.label+' '+factUsd.format(check.observed);
    const sample=([time,amountValue])=>factStamp(time)+' · '+factUsd.format(amountValue);
    return {label,clause:check.clause,note:value+' · '+scope+'.',evidence:{
      samples:check.start?sample(check.start)+' → '+sample(check.end):sample(check.end),
      threshold:check.hours?'A match moves in the stated direction and is within '+check.tolerance+' percentage points.':
        'A match is within '+factUsd.format(check.tolerance)+' of the stated figure.',
      source:check.source}};
  });
  const rest=facts.unassessed.length || !facts.checks.length?
    (facts.checks.length?'“'+facts.unassessed.join('” · “')+'”':'No supported numerical market claim found in this headline.'):null;
  return {checks,rest};
}

export function reactionView(reaction){
  let sentence='No SOL/USDC pool-volume check was scheduled for this headline.';
  if(reaction){
    const {usual,status}=reaction;
    if(usual?.status==='measured'){
      sentence='In the three complete hours after publication, volume in the two sampled SOL/USDC pools was '+
        usual.after.position+' its range for those UTC hours across '+usual.complete+' prior days.';
    }else if(['rose','fell','flat'].includes(status)){
      sentence='The two sampled SOL/USDC pools were measured. Too few comparable days for a usual-range verdict.';
    }else if(reaction.next===null){
      sentence='The scheduled SOL/USDC volume check closed without enough data.';
    }else{
      sentence='SOL/USDC volume check pending'+(Number.isFinite(reaction.next)?' · Next check '+factStamp(reaction.next):'')+'.';
    }
  }
  const link=reaction?'/claim?id='+encodeURIComponent(reaction.id)+
    (reaction.version && ['rose','fell','flat'].includes(reaction.status)?'&v='+reaction.version:''):null;
  return {sentence,link};
}

const metricLabels={price:'Price context',volume:'Rolling 24h volume',cap:'Market cap',peg:'Distance from $1 peg'};
const metricValue=(metric,value)=>metric==='peg'?(value>=0?'+':'')+value.toFixed(3)+'%':money(value,metric==='volume' || metric==='cap');
// What the story watch has observed for a tracked headline since it was published.
export function observationView(story,watch){
  const latest=story.last,lines=[];
  lines.push(story.name+' · '+metricLabels[story.metric]+' · '+(latest?metricValue(story.metric,latest.value):'Awaiting observation'));
  if(latest)lines.push((story.available?'Observed ':'Last available ')+storyTime(latest.time));
  if(story.anchor && latest && ['price','peg'].includes(story.metric)){
    const current=story.metric==='peg'?1+latest.value/100:latest.value;
    const change=(current/story.anchor.price-1)*100;
    lines.push((change>0?'+':'')+change.toFixed(2)+'% in asset price since the pre-publication sample');
    lines.push('Price at or before publication: '+money(story.anchor.price)+' at '+storyTime(story.anchor.time)+'.');
  }
  if(story.revised)lines.push('Updated headline observed '+storyTime(story.revised)+'.');
  if(story.first && latest){
    const first=story.first,delta=latest.value-first.value;
    let change='Waiting for a second observation.';
    if(latest.time>first.time){
      if(story.metric==='peg')change='Change since tracking began: '+delta.toFixed(3)+' percentage points.';
      else if(first.value>0)change='Change since tracking began: '+(delta/first.value*100).toFixed(2)+'%.';
    }
    lines.push('First tracked: '+metricValue(story.metric,first.value)+' at '+storyTime(first.time)+'. '+change);
  }
  if(watch?.checked)lines.push('CoinGecko market data for '+story.coin+'. Last check: '+storyTime(watch.checked)+'.');
  const claim=story.claim?{
    question:story.claim.status==='pending'?'Volume follow-up due '+storyTime(story.claim.next):'Related market activity · SOL/USDC pool volume',
    link:'/claim?id='+story.claim.id}:null;
  return {lines,claim};
}
