import {coverageList,windowLabel} from './coverage.js';
import {timeline} from './charts.js';
import {renderFollow,promiseStrip} from './follow.js';
import {marketBrief,citation} from './market-brief.js';
const byId = id => document.getElementById(id);
function el(tag,text) {
  const node=document.createElement(tag);
  if (text !== undefined) node.textContent=text;
  return node;
}
// Coin logos arrive with the market list as links to CoinGecko's image host, checked on the server.
function coinLogo(url){
  if(!url)return null;
  const image=el('img');image.className='coin-logo';image.alt='';image.loading='lazy';image.decoding='async';
  image.referrerPolicy='no-referrer';image.width=20;image.height=20;image.src=url;image.onerror=()=>image.remove();
  return image;
}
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
const storyTime=ms=>new Date(ms).toLocaleString('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
byId('top-coins').onclick=()=>selectMarket('coins');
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
  }catch{
    if(shownFinding===undefined)byId('finding-body').textContent='The latest comparison is unavailable.';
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
