import {coverageList,storyLink} from './coverage.js';
import {priceExplorer,timeline} from './charts.js';
const byId = id => document.getElementById(id);
function el(tag,text) {
  const node=document.createElement(tag);
  if (text !== undefined) node.textContent=text;
  return node;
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
    asset.append(action(coin.name,'Price of '+coin.id),el('small',coin.symbol));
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
  if (!chat && data.rows?.length) {
    target.append(priceExplorer(data.rows,{request,explain:explainPoint,state:chartState}));
  }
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
      request('/api/coverage?coin=solana').then(data=>news.replaceChildren(coverageList(data,{name:'Solana network'})))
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
function explainPoint(question,result) {
  if(sending)return;
  message('You',question);
  const reply=message('Vision','');
  display(result,reply,true);previousCoin=result.coin;
  thread.scrollTop=thread.scrollHeight;thread.scrollIntoView({block:'nearest'});
}
async function ask(raw) {
  const question=raw.trim();
  if (!question || sending) return;
  sending=true;byId('send').disabled=true;byId('question').value='';
  message('You',question);const reply=message('Vision','Checking CoinGecko…');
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
const groups=new Map([['coins','Top coins'],['movers','Biggest moves'],['stablecoins','Stablecoins'],
  ['defi','DeFi'],['assets','Tokenized assets'],['pools','Solana pools']]);
const cards=new Map(), snapshots=new Map(), errors=new Map();
const chartState={coin:null,days:'1'};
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
  const {body,time}=cards.get(key), data=snapshots.get(key);
  body.replaceChildren();
  const error=errors.get(key);
  time.textContent=data?(error?'Previous snapshot · ':'Retrieved ')+utc(data.retrieved):'';
  if(!data){body.append(el('p',error || 'Loading observations…'));return;}
  if(error)body.append(el('p','Refresh failed.'));
  const pool=key==='pools';
  const rows=(pool?data.pools:data.rows).slice(0,3);
  const caption=pool?'24h trading volume · trending order':key==='movers'?'24h price moves · top 100 by size':'24h price moves · market cap order';
  body.append(el('small',caption));
  if(!rows.length){body.append(el('p','No observations returned.'));return;}
  const values=rows.map(row=>pool?row.volume:row.change);
  const max=Math.max(0,...values.filter(Number.isFinite).map(Math.abs));
  for(const [i,row] of rows.entries()){
    const value=values[i],line=el('div');line.className='mini-row';
    const name=el('span',row.name),amount=el('strong',pool?money(value,true):value===null?'Unavailable':(value>0?'+':'')+value.toFixed(2)+'%');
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
  const article=el('article'),button=el('button',title),body=el('div'),time=el('small');
  article.className='market-card';article.dataset.market=key;button.setAttribute('aria-pressed',String(key===view));
  button.setAttribute('aria-controls','market-detail');button.onclick=()=>selectMarket(key);
  const heading=el('h3'),stories=el('section');stories.className='story-watch';stories.textContent='Checking stories…';
  heading.append(button);article.append(heading,body,time,stories);
  byId('market-cards').append(article);cards.set(key,{button,body,time,stories});renderCard(key);
}
const metricLabels={price:'Price context',volume:'Rolling 24h volume',cap:'Market cap',peg:'Distance from $1 peg'};
const storyTime=ms=>new Date(ms).toLocaleString('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})+' UTC';
function metricValue(metric,value){
  return metric==='peg'?(value>=0?'+':'')+value.toFixed(3)+'%':money(value,metric==='volume'||metric==='cap');
}
function renderStories(card,host,watch){
  const expanded=new Set([...host.querySelectorAll('details[open]')].map(d=>d.dataset.url));
  const heading=el('h4','Following '+card.stories.length+(card.stories.length===1?' story':' stories'));
  host.replaceChildren(heading);
  if(card.partial)host.append(el('small','Some news sources could not be updated.'));
  if(!card.stories.length)host.append(el('p','No matching stories found in the past seven days.'));
  for(const story of card.stories){
    const group=el('div'),link=storyLink(story);
    group.append(el('small',story.publisher+' · '+storyTime(story.time)),link);
    const latest=story.last;
    group.append(el('p',story.name+' · '+metricLabels[story.metric]+' · '+(latest?metricValue(story.metric,latest.value):'Awaiting observation')));
    const details=el('details');details.dataset.url=story.url;details.open=expanded.has(story.url);
    const summary=el('summary',latest?(story.available?'Observed ':'Last available ')+storyTime(latest.time):'Tracking details');
    details.append(summary);
    if(story.anchor && latest && ['price','peg'].includes(story.metric)){
      const price=story.metric==='peg'?1+latest.value/100:latest.value;
      const change=(price/story.anchor.price-1)*100;
      group.append(el('p',(change>0?'+':'')+change.toFixed(2)+'% in asset price since the pre-publication sample'));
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
    host.append(group);
  }
}
let storyRequest=false;
async function readStories(){
  if(storyRequest)return;
  storyRequest=true;
  try{
    const watch=await request('/api/story-watch');
    if(!watch.checked)return;
    const feature=byId('volume-finding');
    feature.hidden=!watch.finding;
    if(watch.finding){
      const f=watch.finding;
      const direction={rose:'rose',fell:'fell',flat:'was unchanged'}[f.status];
      const link=el('a','Check this claim');
      link.href='/claim?id='+f.id+'&v='+f.version;
      feature.replaceChildren(el('small','Vision · '+storyTime(f.published)),
        el('h3','Volume '+direction+' across two sampled SOL/USDC pools'),
        el('p',money(f.before)+' before publication · '+money(f.after)+' after'),link);
    }
    for(const [key,card] of Object.entries(watch.cards)){
      if(cards.has(key))renderStories(card,cards.get(key).stories,watch);
    }
  }catch{
    for(const {stories} of cards.values()){
      if(!stories.querySelector('h4'))stories.textContent='Story updates unavailable.';
      else if(!stories.querySelector('.watch-error')){
        const note=el('p','Showing saved stories. Latest check unavailable.');note.className='watch-error';stories.prepend(note);
      }
    }
  }finally{storyRequest=false;}
}
byId('detail-title').tabIndex=-1;
let latestQuoteTime='';
function showQuotes(data){
  if(latestQuoteTime && data.retrieved<latestQuoteTime)return;
  latestQuoteTime=data.retrieved;
  byId('quote-time').textContent='Retrieved '+utc(data.retrieved)+' · checks every minute';
  const quotes=byId('quotes');quotes.replaceChildren();
  for(const row of data.rows.filter(r=>Number.isFinite(r.price)).slice(0,6)){
    const button=action('', 'Price of '+row.id);
    button.setAttribute('aria-label','Ask Vision for the price of '+row.name);
    button.append(el('small',row.symbol),el('b',money(row.price)));
    quotes.append(button);
  }
  if(!quotes.childElementCount)quotes.textContent='No verified price observations.';
}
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
