const byId = id => document.getElementById(id);
function el(tag,text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent=text;
  return node;
}
async function request(path) {
  const response = await fetch(path,{headers:{'X-Pool-Brief':'desk'}});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Request failed.');
  return result;
}
const currency = value => value==null ? 'Unavailable' : value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
function display(data,target) {
  target.replaceChildren();
  if (target.id==='answer') target.append(el('h3',data.title),el('p',data.detail || ''));
  if (data.pools) {
    const grid = el('div'); grid.className='grid';
    for (const pool of data.pools) {
      const card=el('article'),button=el('button','Today UTC'), rolling=el('button','Last 24 hours');
      rolling.onclick=()=>ask('Busiest hour for pool '+pool.address+' last 24 hours');
      button.onclick=()=>ask('Busiest hour for pool '+pool.address);
      card.append(el('h3',pool.name),el('p',pool.venue),el('p','24h volume · '+currency(pool.volume)),el('p','Busiest hour'),button,rolling);
      grid.append(card);
    }
    if (!data.pools.length) grid.append(el('p','No eligible Solana pools returned.'));
    target.append(grid);
  }
  if (data.sources.length) {
    const details=el('details');details.append(el('summary','Inspect source and observations'));
    details.append(el('p','Retrieved '+data.retrieved));
    for(const path of data.sources) details.append(el('code','CoinGecko API · '+path));
    for(const [time,volume] of data.hours || []) details.append(el('code',new Date(time*1000).toISOString()+' · '+currency(volume)));
    target.append(details);
  }
}
let current=0;
async function ask(question) {
  const turn=++current;
  const target=byId('answer');byId('question').value=question;target.textContent='Checking your question…';
  target.scrollIntoView({block:'nearest'});
  try {
    const result=await request('/api/ask?q='+encodeURIComponent(question));
    if(turn===current) display(result,target);
  } catch(error) { if(turn===current) target.textContent=error.message; }
}
document.querySelector('form').onsubmit=e=>{e.preventDefault();ask(byId('question').value);};
for(const b of document.querySelectorAll('.examples button')) b.onclick=()=>ask(b.textContent);
let busy=false, last;
async function refresh() {
  if(busy) return;
  busy=true;byId('refresh').disabled=true;byId('status').textContent='Checking CoinGecko…';
  try {
    const data=await request('/api/today');display(data,byId('feed'));last=data.retrieved;
    byId('status').textContent='Retrieved '+last+' · updates every five minutes while visible.';
  } catch(error) { byId('status').textContent=(last?'Showing previous snapshot from '+last+'. ':'')+error.message; }
  finally { busy=false;byId('refresh').disabled=false; }
}
byId('refresh').onclick=refresh;
refresh();
setInterval(()=>{if(!document.hidden) refresh();},300_000);
