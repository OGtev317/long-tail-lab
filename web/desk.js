import {coverageList,windowLabel} from './coverage.js';
import {timeline} from './charts.js';
import {renderFollow,promiseStrip} from './follow.js';
import {marketBrief,citation} from './market-brief.js';
import {renderHeadlineFacts,renderReaction} from './headline-facts.js';
import {storyChart,renderMoves,renderTape} from './story-terminal.js';
const byId = id => document.getElementById(id);
function el(tag,text) {
  const node=document.createElement(tag);
  if (text !== undefined) node.textContent=text;
  return node;
}
// Coin logos arrive with the market list as links to CoinGecko's image host, checked on the server.
const logos=new Map();
function coinLogo(url){
  if(!url)return null;
  const image=el('img');image.className='coin-logo';image.alt='';image.loading='lazy';image.decoding='async';
  image.referrerPolicy='no-referrer';image.width=20;image.height=20;image.src=url;image.onerror=()=>image.remove();
  return image;
}
const logoFor=id=>coinLogo(logos.get(id));
async function request(path) {
  const response=await fetch(path,{headers:{'X-Pool-Brief':'desk'}});
  const result=await response.json();
  if (!response.ok) throw Error(result.error || 'Request failed.');
  return result;
}
function money(value,compact=false) {
  if (!Number.isFinite(value)) return 'Unavailable';
  return value.toLocaleString('en-US',{style:'currency',currency:'USD',notation:compact?'compact':'standard',
    ...(compact?{maximumFractionDigits:2}:{maximumSignificantDigits:6})});
}
function action(label, question) {
  const button=el('button',label);
  button.onclick=()=>ask(question);
  return button;
}
function marketsTable(rows) {
  const table=el('table'),head=table.createTHead().insertRow();
  for(const title of ['Asset','Price','24h change','24h volume','Market cap']) head.append(el('th',title));
  const body=table.createTBody();
  for(const coin of rows) {
    const tr=body.insertRow(),asset=tr.insertCell();
    asset.append(...[coinLogo(coin.image)].filter(Boolean),action(coin.name,'Price of '+coin.id),el('small',coin.symbol));
    tr.insertCell().textContent=money(coin.price);
    const change=tr.insertCell();
    change.textContent=coin.change===null?'Unavailable':(coin.change>0?'+':'')+coin.change.toFixed(2)+'%';
    if (coin.change) change.className=coin.change>0?'gain':'loss';
    tr.insertCell().textContent=money(coin.volume,true);
    tr.insertCell().textContent=money(coin.cap,true);
  }
  const scroll=el('div');scroll.className='table-scroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','Scrollable market data');
  scroll.append(table);return scroll;
}
function display(data,target,chat=false) {
  target.replaceChildren();
  if (chat) target.append(el('strong',data.title));
  if (data.detail) target.append(el('p',data.detail));
  if(data.hours?.length) {
    target.append(timeline(data.hours.map(([seconds,volume])=>[seconds*1000,volume]),{bars:true}));
  }
  if(data.stories)target.append(coverageList(data));
  else if(chat && data.coin)target.append(action('Related headlines','News for '+data.coin));
  if (data.rows) target.append(data.rows.length?marketsTable(data.rows):el('p','No observations returned.'));
  if (data.pools) {
    const grid=el('div');grid.className='grid';
    for (const pool of data.pools) {
      const card=el('article'),q='Busiest hour for pool '+pool.address;
      card.append(el('h3',pool.name),el('small',pool.venue),el('p','24h volume · '+money(pool.volume,true)),el('b','Busiest hour'),action('Today UTC',q),action('Last 24 hours',q+' last 24 hours'));
      const max=Math.max(...data.pools.map(p=>p.volume ?? 0));
      if(Number.isFinite(pool.volume) && max>0){
        const scale=el('meter');scale.min=0;scale.max=max;scale.value=pool.volume;
        scale.setAttribute('aria-label','Trading volume compared with the highest volume among the displayed pools');
        card.insertBefore(scale,card.querySelector('b'));
      }
      grid.append(card);
    }
    target.append(data.pools.length?grid:el('p','No eligible Solana pools returned.'));
    if(!chat) {
      const news=el('div','Checking Solana network coverage…');target.append(news);
      request('/api/coverage?coin=solana').then(data=>news.replaceChildren(coverageList(data,{name:'Solana network',collapsed:true})))
        .catch(()=>{news.textContent='Solana network news is unavailable.';});
    }
  }
  if (data.sources.length) {
    const details=el('details');details.append(el('summary','View source'),el('p','CoinGecko · Retrieved '+data.retrieved));
    for(const path of data.sources) details.append(el('code',path));
    for(const [time,volume] of data.hours || []) details.append(el('code',new Date(time*1000).toISOString()+' · '+money(volume)));
    target.append(details);
  }
}
const thread=byId('thread');
function message(name,text) {
  const turn=el('div');turn.className=name==='You'?'turn user':'turn';
  const body=el('div',text);turn.append(el('small',name),body);thread.append(turn);
  thread.scrollTop=thread.scrollHeight;return body;
}
let sending=false, previousCoin=null;
async function ask(raw) {
  const question=raw.trim();
  if (!question || sending) return;
  sending=true;byId('send').disabled=true;byId('question').value='';
  message('You',question);const reply=message('SnarkBytes','Checking CoinGecko…');
  thread.scrollIntoView({block:'nearest'});
  try {
    const params=new URLSearchParams({q:question});
    if (previousCoin) params.set('coin',previousCoin);
    const result=await request('/api/ask?'+params);
    previousCoin=result.coin || null;
    display(result,reply,true);
  } catch(error) {reply.textContent=error.message;previousCoin=null;}
  finally {sending=false;byId('send').disabled=false;thread.scrollTop=thread.scrollHeight;}
}
document.querySelector('form').onsubmit=e=>{e.preventDefault();ask(byId('question').value);};
for(const b of document.querySelectorAll('.examples button')) b.onclick=()=>ask(b.textContent);
const groups=new Map([['coins','Solana ecosystem'],['movers','Ecosystem movers'],['pools','Solana pools']]);
const cards=new Map(), snapshots=new Map(), errors=new Map();
let view='coins', busy=false;
const utc=iso=>new Date(iso).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';

function renderDetail(){
  const data=snapshots.get(view),error=errors.get(view);
  byId('detail-title').textContent=groups.get(view);
  byId('status').textContent=error
    ? (data?'Previous snapshot · '+utc(data.retrieved)+'. ':'')+error
    : data?'Retrieved '+utc(data.retrieved):'Checking CoinGecko…';
  if(data) display(data,byId('feed'));else byId('feed').replaceChildren();
}
function selectMarket(key){
  view=key;
  for(const [which,card] of cards) card.button.setAttribute('aria-pressed',String(which===view));
  renderDetail();
  byId('detail-title').focus({preventScroll:true});byId('market-detail').scrollIntoView({block:'start'});
}
function renderCard(key){
  const card=cards.get(key);
  if(!card)return;
  const {body,time}=card, data=snapshots.get(key);
  body.replaceChildren();
  const error=errors.get(key);
  time.textContent=data&&error?'Last retrieved '+storyTime(data.retrieved):'';
  if(!data){body.append(el('p',error || 'Loading observations…'));return;}
  if(error)body.append(el('p','Refresh failed.'));
  const pool=key==='pools';
  const rows=(pool?data.pools:data.rows).slice(0,3);
  const caption=pool?'Trading volume':key==='movers'?'Largest price changes':'Price change';
  body.append(el('small',caption));
  if(!rows.length){body.append(el('p','No observations returned.'));return;}
  const values=rows.map(row=>pool?row.volume:row.change);
  const max=Math.max(0,...values.filter(Number.isFinite).map(Math.abs));
  for(const [i,row] of rows.entries()){
    const value=values[i],line=el('div');line.className='mini-row';
    const name=el('span',row.name),amount=el('strong',pool?money(value,true):value===null?'Unavailable':(value>0?'+':'')+value.toFixed(2)+'%');
    const mark=pool?null:coinLogo(row.image);if(mark)name.prepend(mark);
    if(!pool && value!==null) amount.className=value>0?'gain':value<0?'loss':'';
    line.append(name,amount);
    if(Number.isFinite(value) && max>0){
      const bar=el('meter');bar.min=0;bar.max=max;bar.value=Math.abs(value);
      bar.setAttribute('aria-hidden','true');line.append(bar);
    }
    body.append(line);
  }
}
for(const [key,title] of groups){
  if(key==='coins')continue;
  const article=el('article'),button=el('button',title),body=el('div'),time=el('small');
  article.className='market-card';article.dataset.market=key;button.setAttribute('aria-pressed',String(key===view));
  button.setAttribute('aria-controls','market-detail');button.onclick=()=>selectMarket(key);
  const heading=el('h3');
  heading.append(button);article.append(heading,body,time);
  byId('market-cards').append(article);cards.set(key,{button,body,time});renderCard(key);
}
const metricLabels={price:'Price context',volume:'Rolling 24h volume',cap:'Market cap',peg:'Distance from $1 peg'};
const storyTime=ms=>new Date(ms).toLocaleString('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
function metricValue(metric,value){
  return metric==='peg'?(value>=0?'+':'')+value.toFixed(3)+'%':money(value,metric==='volume'||metric==='cap');
}
const newsSelect=byId('news-category');
for(const [key,title] of groups)newsSelect.add(new Option(title,key));
let lastWatch,newsFailed=false;
function trackingDetails(group,story){
  const watch=lastWatch;
  const latest=story.last;
  const observation=story.name+' · '+metricLabels[story.metric]+' · '+(latest?metricValue(story.metric,latest.value):'Awaiting observation');
  const details=el('div');details.className='story-observation';
  const summary=el('strong','Market observations');
  if(latest)details.append(el('p',(story.available?'Observed ':'Last available ')+storyTime(latest.time)));
  details.prepend(summary,el('p',observation));
  if(story.anchor && latest && ['price','peg'].includes(story.metric)){
    const price=story.metric==='peg'?1+latest.value/100:latest.value;
    const change=(price/story.anchor.price-1)*100;
    details.append(el('p',(change>0?'+':'')+change.toFixed(2)+'% in asset price since the pre-publication sample'));
    details.append(el('p','Price at or before publication: '+money(story.anchor.price)+' at '+storyTime(story.anchor.time)+'.'));
  }
  if(story.revised)details.append(el('p','Updated headline observed '+storyTime(story.revised)+'.'));
  if(story.first && latest){
    const first=story.first,delta=latest.value-first.value;
    let change='Waiting for a second observation.';
    if(latest.time>first.time){
      if(story.metric==='peg')change='Change since tracking began: '+delta.toFixed(3)+' percentage points.';
      else if(first.value>0)change='Change since tracking began: '+(delta/first.value*100).toFixed(2)+'%.';
    }
    details.append(el('p','First tracked: '+metricValue(story.metric,first.value)+' at '+storyTime(first.time)+'. '+change));
  }
  details.append(el('p','CoinGecko market data for '+story.coin+'. Last check: '+storyTime(watch.checked)+'.'));
  group.append(details);
  if(story.claim){
    const track=story.claim;
    const question=el('p',track.status==='pending'?'Volume follow-up due '+storyTime(track.next):
      'Related market activity · SOL/USDC pool volume');
    const check=el('a','Explore trading around this story');check.href='/claim?id='+track.id;
    check.target='_blank';check.rel='noopener';check.className='check-link';
    group.append(question,check);
  }
}

let stream,wire={stories:[],checked:null,stale:false},connection='connecting';
let accepted=null,limit=matchMedia('(max-width: 40rem)').matches?5:12,selected=null,shown=0;
let chartRefresh=null,chartLifecycle=null,displayedMarket=null;

function renderPair(){
  if(!displayedMarket)return;
  const {market,asset}=displayedMarket;
  const marks=el('span');marks.className='pair-logos';
  marks.append(...(market.kind==='pool'?['solana','usd-coin']:[asset.id]).map(logoFor).filter(Boolean));
  byId('story-pair').replaceChildren(...(marks.childElementCount?[marks]:[]),document.createTextNode(market.label));
}
const rowNodes=new Map();
function feedArticles(){
  const filter=newsSelect.value;
  const tracked=new Map();
  for(const [key,card] of Object.entries(lastWatch?.cards||{})){
    if(filter==='all' || key===filter)for(const story of card.stories)tracked.set(story.url,story);
  }
  const ids=filter==='pools'?['solana']:(snapshots.get(filter)?.rows||[]).map(r=>r.id);
  const stories=new Map(tracked);
  for(const story of wire.stories){
    const match=tracked.get(story.url);
    if(filter==='all' || match || story.tags.some(id=>ids.includes(id))){
      const sameVersion=match?.title===story.title && match.time===story.time;
      stories.set(story.url,sameVersion?{...story,...match}:story);
    }
  }
  return [...stories.values()].sort((a,b)=>b.time-a.time || a.url.localeCompare(b.url));
}
// The selected headline fills the terminal: its market in the middle, the move around it and the
// headline check on the right, and the largest Solana trades below. Only the latest selection renders.
function selectStory(story,user=false){
  selected=story;
  const version=++shown,current=()=>version===shown;
  for(const [url,row] of rowNodes)row.setAttribute('aria-pressed',String(url===story.url));
  const q=new URLSearchParams({url:story.url,title:story.title,time:story.time});
  const card=el('div');card.className='story-card';
  const original=el('a','Read at '+story.publisher);original.href=story.url;original.rel='noopener noreferrer';original.target='_blank';
  card.append(el('small',story.publisher+' · '+storyTime(story.time)),el('h3',story.title));
  if(story.image){
    const thumb=el('img');thumb.className='story-thumb';thumb.alt='';thumb.loading='lazy';thumb.referrerPolicy='no-referrer';
    thumb.src=story.image;thumb.onerror=()=>thumb.remove();card.append(thumb);
  }
  card.append(original);
  const moves=el('section');moves.className='story-moves';moves.append(el('p','Measuring the move around publication…'));
  const facts=el('section');facts.className='headline-facts';
  const notice=el('p','Checking headline…');notice.setAttribute('role','status');facts.append(notice);
  byId('story-facts').replaceChildren(card,moves,facts);
  if(story.direct){
    const more=el('details');more.className='wire-observations';more.append(el('summary','Market observations'));
    more.ontoggle=()=>{if(more.open && more.children.length===1)trackingDetails(more,story);};
    byId('story-facts').append(more);
  }
  request('/api/headline-facts?'+q).then(report=>{if(current())renderHeadlineFacts(facts,report,story.claim);}).catch(error=>{
    if(!current())return;
    notice.textContent=error.message;
    const retry=el('button','Retry headline check');retry.onclick=()=>selectStory(selected);facts.append(retry);
  });
  displayedMarket=null;
  byId('story-pair').textContent='Market around the story';byId('story-source').textContent='Loading…';
  byId('story-chart').replaceChildren(el('p','Loading the market around publication…'));
  byId('story-tape').replaceChildren(el('p','Loading trades…'));
  chartLifecycle?.abort();
  let chartPending=false,chartSettled=false,hasChart=false;
  chartRefresh=async()=>{
    const host=byId('story-chart');
    if(!current() || document.hidden || chartPending || chartSettled || host.contains(document.activeElement))return;
    chartPending=true;
    try{
      const report=await request('/api/story-chart?'+q);
      if(!current() || host.contains(document.activeElement))return;
      const pool=report.market.kind==='pool';
      const series=report.candles??report.points;
      if(hasChart && !series?.length){
        markDelay();
        return;
      }
      displayedMarket=report;
      renderPair();
      byId('story-source').textContent=(pool?'Solana on-chain · 5-minute candles':'Global aggregate')+
        ' · Checked '+storyTime(report.retrieved);
      chartLifecycle?.abort();
      chartLifecycle=new AbortController();
      host.replaceChildren(storyChart(report,chartLifecycle.signal));
      renderMoves(moves,report);renderTape(byId('story-tape'),report);
      hasChart=Boolean(series?.length);
      chartSettled=hasChart && report.retrieved>=report.until &&
        (pool?Boolean(report.tape):report.asset.id!=='solana');
    }catch(error){
      if(!current())return;
      if(hasChart){markDelay();return;}
      byId('story-source').textContent='';
      host.replaceChildren(el('p',error.message));
      moves.replaceChildren(el('p','The move around publication is unavailable.'));
      byId('story-tape').replaceChildren();
    }finally{chartPending=false;}
  };
  function markDelay(){
    const label=byId('story-source');
    if(!label.textContent.endsWith(' · Update delayed'))label.textContent+=' · Update delayed';
  }
  void chartRefresh();
  if(user && matchMedia('(max-width: 62rem)').matches)byId('story-pair').scrollIntoView({behavior:'smooth',block:'start'});
}

function renderNews(force=false){
  const host=byId('news-body'),stories=feedArticles();
  const reconnect=connection==='reconnecting',partial=wire.stale || (newsFailed && newsSelect.value!=='all');
  byId('wire-status').textContent=(reconnect?'Reconnecting':partial?'Update delayed':wire.checked?'Live':'Connecting')+
    (wire.checked?' · Last checked '+storyTime(wire.checked):'')+' · Checks every minute';
  const arrived=accepted?stories.filter(s=>!accepted.has(s.url)):[];
  // New headlines wait behind a button while the reader is scrolled into the list or working in it.
  const reading=host.scrollTop>4 || host.contains(document.activeElement);
  const hold=accepted && accepted.size && !force && reading && arrived.length;
  const reveal=byId('wire-new');reveal.hidden=!hold;
  if(hold){reveal.textContent='Show '+arrived.length+' new '+(arrived.length===1?'story':'stories');}
  else accepted=new Set(stories.map(s=>s.url));
  const list=stories.filter(s=>accepted.has(s.url)),visible=list.slice(0,limit);
  byId('wire-more').hidden=list.length<=limit;
  const keep=new Set(visible.map(s=>s.url));
  for(const [url,row] of rowNodes)if(!keep.has(url)){row.remove();rowNodes.delete(url);}
  let prior=null;
  for(const story of visible){
    let row=rowNodes.get(story.url);
    if(!row){
      row=el('button');row.type='button';row.className='news-row';
      row.append(el('small'),el('strong'));rowNodes.set(story.url,row);
      row.onclick=()=>selectStory(row.story,true);
    }
    row.story=story;
    row.setAttribute('aria-pressed',String(story.url===selected?.url));
    const marked=[...new Set([...(story.tags??[]),...(story.coin?[story.coin]:[])])].filter(id=>logos.has(id)).slice(0,3);
    const metaKey=JSON.stringify([marked.map(id=>logos.get(id)),story.publisher,story.time]);
    if(row.metaKey!==metaKey){
      row.metaKey=metaKey;
      row.firstChild.replaceChildren(...marked.map(logoFor),document.createTextNode(story.publisher+' · '+storyTime(story.time)));
    }
    row.lastChild.textContent=story.title;
    const next=prior?prior.nextElementSibling:host.firstElementChild;
    if(next!==row)host.insertBefore(row,next);
    prior=row;
  }
  let empty=host.querySelector('.wire-empty');
  if(!visible.length){
    if(!empty){empty=el('p');empty.className='wire-empty';host.append(empty);}
    empty.textContent=wire.checked?'No recent headlines for this market.':partial || reconnect?'Headlines temporarily unavailable.':'Checking stories…';
  }else empty?.remove();
  // Keep the selection current: a revised headline is checked again; a new follow-up status replaces the old one.
  const latest=selected && stories.find(s=>s.url===selected.url);
  if(latest && (latest.title!==selected.title || latest.time!==selected.time))selectStory(latest);
  else if(latest && JSON.stringify(latest.claim)!==JSON.stringify(selected.claim)){
    selected=latest;
    const reaction=byId('story-facts').querySelector('.fact-reaction');
    if(reaction)renderReaction(reaction,latest.claim);
  }
  if(!selected && visible.length)selectStory(visible[0]);
}
newsSelect.onchange=()=>{
  accepted=null;
  byId('news-body').scrollTop=0;
  if(selected && !feedArticles().some(story=>story.url===selected.url)){
    selected=null;shown++;chartRefresh=null;displayedMarket=null;chartLifecycle?.abort();
    byId('story-pair').textContent='Market around the story';
    byId('story-source').textContent='';
    byId('story-chart').replaceChildren(el('p','Select a headline to see its market.'));
    byId('story-facts').replaceChildren(el('p','Select a headline to check it.'));
    byId('story-tape').replaceChildren(el('p','Trades appear for SOL stories.'));
  }
  renderNews(true);
};
setInterval(()=>chartRefresh?.(),60000);
byId('wire-more').onclick=()=>{limit+=10;renderNews(true);};
byId('wire-new').onclick=()=>{byId('news-body').scrollTop=0;renderNews(true);byId('news-body').querySelector('.news-row')?.focus();};
function connectWire(){
  if(stream || document.hidden)return;
  connection='connecting';
  stream=new EventSource('/api/news-stream');
  stream.onmessage=e=>{wire=JSON.parse(e.data);connection='open';renderNews();};
  stream.onerror=()=>{connection='reconnecting';renderNews();};
}
function disconnectWire(){stream?.close();stream=null;}
byId('top-coins').onclick=()=>selectMarket('coins');
document.addEventListener('visibilitychange',()=>{if(document.hidden)disconnectWire();else connectWire();});
connectWire();
let shownFinding;
function renderFinding(finding){
  const target=byId('finding-body'),key=finding ? finding.id+':'+finding.version : null;
  if(shownFinding===key)return;
  shownFinding=key;
  const brief=finding && marketBrief(finding);
  if(!brief){
    target.replaceChildren(el('p','No complete pool comparison is available yet. Check the market data and news below.'));
    return;
  }
  const link=el('a','Open chart and sources');
  link.href='/claim?id='+encodeURIComponent(finding.id)+'&v='+finding.version;
  const windows=el('div');windows.className='window-pair';
  for(const [label,start,end] of [
    ['3 hours before',finding.window.beforeStart,finding.window.beforeEnd],
    ['3 hours after',finding.window.afterStart,finding.window.afterEnd]]){
    const period=el('div');period.append(el('strong',label),el('small',windowLabel(start,end)));windows.append(period);
  }
  const actions=el('div');actions.className='brief-actions';
  const copy=el('button','Copy finding'),feedback=el('span');
  copy.type='button';feedback.setAttribute('role','status');
  copy.onclick=async()=>{
    const text=citation(finding);
    try{
      await navigator.clipboard.writeText(text);
      feedback.textContent='Copied with dates and attribution.';
    }catch{
      let field=target.querySelector('textarea');
      if(!field){
        field=el('textarea');field.readOnly=true;field.rows=7;field.setAttribute('aria-label','Market finding text');target.append(field);
      }
      field.value=text;field.focus();field.select();
      feedback.textContent='Copy the selected text.';
    }
  };
  actions.append(link,copy,feedback);
  target.replaceChildren(el('h3',brief.movement),
    el('p','Around “'+finding.story.title+'” · '+finding.story.publisher+' · '+storyTime(finding.articleTime)),
    ...brief.notes.map(note=>el('p',note)),windows,actions);
}

let storyRequest=false;
async function readStories(){
  if(storyRequest)return;
  storyRequest=true;
  try{
    const watch=await request('/api/story-watch');
    if(!watch.checked)return;
    renderFinding(watch.finding);
    const followed=byId('follow-cards'),items=watch.followed;
    // Tickets with the promised check's timeline, its stamp and, once checked, the usual range (follow.js).
    renderFollow(followed,items.slice(0,3));
    promiseStrip(byId('promise-strip'),watch.promises);
    if(!items.length)followed.append(el('p','No SOL/USDC follow-ups are active yet.'));
    lastWatch=watch;newsFailed=false;
    renderNews();
  }catch{
    newsFailed=true;
    if(shownFinding===undefined)byId('finding-body').textContent='The latest comparison is unavailable.';
    renderNews();
  }finally{storyRequest=false;}
}
byId('detail-title').tabIndex=-1;
let latestQuoteTime='';
let solPeriod='7', solRequest=0;
async function showSolChart(){
  const version=++solRequest, target=byId('sol-chart');
  for(const button of document.querySelectorAll('[data-sol-days]'))button.setAttribute('aria-pressed',String(button.dataset.solDays===solPeriod));
  target.textContent='Loading price history…';
  try{
    const data=await request('/api/history?'+new URLSearchParams({coin:'solana',days:solPeriod}));
    if(version!==solRequest)return;
    target.replaceChildren(timeline(data.points,{gapMs:solPeriod==='1'?15*60000:3*3600000}));
  }catch{
    if(version===solRequest)target.textContent='Price history unavailable. Try another timeframe.';
  }
}
for(const button of document.querySelectorAll('[data-sol-days]'))button.onclick=()=>{solPeriod=button.dataset.solDays;showSolChart();};
showSolChart();
function showQuotes(data){
  const nextLogos=Object.entries(data.logos ?? {});
  if(nextLogos.length!==logos.size || nextLogos.some(([id,url])=>logos.get(id)!==url)){
    logos.clear();
    for(const [id,url] of nextLogos)logos.set(id,url);
    renderPair();renderNews();
  }
  const sol=data.rows.find(row=>row.id==='solana');
  if(sol){
    byId('sol-price').textContent=money(sol.price);
    const change=byId('sol-change');
    change.textContent=Number.isFinite(sol.change)?(sol.change>0?'+':'')+sol.change.toFixed(2)+'% · last 24 hours':'24-hour change unavailable';
    change.className=sol.change>0?'gain':sol.change<0?'loss':'';
  }
  if(latestQuoteTime && data.retrieved<latestQuoteTime)return;
  latestQuoteTime=data.retrieved;
  byId('quote-time').textContent='Global prices · retrieved '+utc(data.retrieved)+' · checks every minute';
  const quotes=byId('quotes');
  if(quotes.contains(document.activeElement))return;
  quotes.replaceChildren();
  const track=el('div');track.className='ticker-track';
  const group=el('div');group.className='ticker-group';
  for(const row of data.rows.filter(r=>Number.isFinite(r.price)).slice(0,6)){
    const button=action('', 'Price of '+row.id);
    button.setAttribute('aria-label','Ask SnarkBytes for the price of '+row.name);
    const symbol=el('small',row.symbol),mark=coinLogo(row.image);if(mark)symbol.prepend(mark);
    button.append(symbol,el('b',money(row.price)));
    group.append(button);
  }
  if(!group.childElementCount){quotes.textContent='No price observations available.';return;}
  const repeat=group.cloneNode(true);repeat.setAttribute('aria-hidden','true');
  for(const [index,button] of [...repeat.children].entries()){
    button.tabIndex=-1;
    button.onclick=()=>group.children[index].click();
  }
  track.append(group,repeat);quotes.append(track);
}
byId('ticker-pause').onclick=()=>{
  const button=byId('ticker-pause'),paused=button.getAttribute('aria-pressed')!=='true';
  button.setAttribute('aria-pressed',String(paused));
  button.textContent=paused?'Resume ticker':'Pause ticker';
  byId('quotes').classList.toggle('paused',paused);
};
function quoteError(){
  byId('quote-time').textContent=latestQuoteTime?'Previous prices · '+utc(latestQuoteTime)+' · refresh failed':'Live prices unavailable';
}
async function refresh(){
  if(busy)return;
  busy=true;byId('refresh').disabled=true;
  try{
    await Promise.all([...groups.keys()].map(async key=>{
      try{
        const data=await request('/api/today?view='+key);
        snapshots.set(key,data);errors.delete(key);
        if(key==='coins')showQuotes(data);
      }catch(error){errors.set(key,error.message);if(key==='coins')quoteError();}
      renderCard(key);
      if(key===view)renderDetail();
    }));
  }finally{busy=false;byId('refresh').disabled=false;}
}
byId('refresh').onclick=()=>{refresh();readStories();};
refresh();readStories();
setInterval(()=>{if(!document.hidden)readStories();},60_000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)readStories();});
let ticks=0, checkingQuotes=false;
setInterval(async()=>{
  if(document.hidden || busy || checkingQuotes)return;
  if(++ticks%5===0){refresh();return;}
  checkingQuotes=true;
  try{showQuotes(await request('/api/today?view=coins'));}
  catch{quoteError();}
  finally{checkingQuotes=false;}
},60_000);
