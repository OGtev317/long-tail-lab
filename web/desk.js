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
  if (data.rows) target.append(data.rows.length?marketsTable(data.rows):el('p','No observations returned.'));
  if (data.pools) {
    const grid=el('div');grid.className='grid';
    for (const pool of data.pools) {
      const card=el('article'),q='Busiest hour for pool '+pool.address;
      card.append(el('h3',pool.name),el('small',pool.venue),el('p','24h volume · '+money(pool.volume,true)),el('b','Busiest hour'),action('Today UTC',q),action('Last 24 hours',q+' last 24 hours'));
      grid.append(card);
    }
    target.append(data.pools.length?grid:el('p','No eligible Solana pools returned.'));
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
let view='coins', version=0;
const snapshots=new Map();
async function refresh() {
  const ticket=++version, key=view, previous=snapshots.get(key);
  byId('refresh').disabled=true;
  if(previous) display(previous,byId('feed')); else byId('feed').replaceChildren();
  byId('status').textContent='Checking CoinGecko…';
  try {
    const data=await request('/api/today?view='+key);
    if (version!==ticket) return;
    snapshots.set(key,data);display(data,byId('feed'));
    byId('status').textContent='Retrieved '+new Date(data.retrieved).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit', timeZone:'UTC'})+' UTC';
  } catch(error) {
    if(version===ticket) byId('status').textContent=(previous?'Showing previous snapshot from '+previous.retrieved+'. ':'')+error.message;
  } finally {if(version===ticket) byId('refresh').disabled=false;}
}
for (const button of byId('views').querySelectorAll('button')) {
  button.onclick=()=>{
    view=button.dataset.view;
    for(const option of byId('views').children) option.setAttribute('aria-pressed',String(option===button));
    refresh();
  };
}
byId('refresh').onclick=refresh;refresh();
setInterval(()=>{if(!document.hidden && !byId('refresh').disabled) refresh();},300_000);
