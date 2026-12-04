// The story terminal: one headline's market around publication, the move on either side of it,
// and the largest trades on Solana. Every figure comes from /api/story-chart.
const make=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
const minute=60000,hour=60*minute,step=5*minute;
const hhmm=time=>new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(time);
const stamp=time=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(time)+' UTC';
const price=(value,digits=6)=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:value>=1000?digits+1:digits});
const compact=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2});
const percent=value=>value===null?'—':(value>0?'+':'')+value.toFixed(2)+'%';
const amount=value=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:value>=100?1:3}):'—';

function link(label,url){
  const anchor=make('a',label);
  anchor.href=url;anchor.target='_blank';anchor.rel='noopener noreferrer';
  return anchor;
}

// Candles (or global price samples) across six hours either side of publication, with the
// three-hour comparison windows shaded and the story pinned at its publication minute.
export function storyChart(report,signal){
  const box=make('div');box.className='story-chart';
  const bars=report.candles,samples=report.points,series=bars ?? samples;
  if(!series || series.length<2){
    box.append(make('p','There are too few market observations around this story to draw a chart.'));
    return box;
  }
  const readout=make('p'),canvas=make('canvas'),range=make('input');
  readout.className='chart-readout';readout.setAttribute('aria-hidden','true');
  canvas.setAttribute('aria-hidden','true');
  range.type='range';range.min='0';range.max=String(series.length-1);
  range.setAttribute('aria-label',bars?'Step through five-minute candles':'Step through price samples');
  box.append(readout,canvas,range);
  const {from,until,publication:pin}=report;
  const lows=bars?bars.map(c=>c.low):samples.map(p=>p[1]),highs=bars?bars.map(c=>c.high):samples.map(p=>p[1]);
  let low=Math.min(...lows),high=Math.max(...highs);
  const pad=(high-low)*.08 || high*.002;low-=pad;high+=pad;
  const most=bars?Math.max(0,...bars.map(c=>c.volume)):0;
  const ctx=canvas.getContext('2d');
  let index=series.length-1,W=600,H=300;
  const geometry=()=>{
    const right=W-62,top=26,priceBottom=bars?Math.round(H*.72):H-30,volumeTop=priceBottom+12,bottom=H-24;
    return {left:8,right,top,priceBottom,volumeTop,bottom,
      x:time=>8+(time-from)/(until-from)*(right-8),y:value=>priceBottom-(value-low)/(high-low)*(priceBottom-top)};
  };
  const timeOf=i=>bars?bars[i].time:samples[i][0];
  function describe(i){
    if(bars){
      const c=bars[i];
      return hhmm(c.time)+'–'+hhmm(c.time+step)+' UTC · O '+price(c.open)+' H '+price(c.high)+' L '+price(c.low)+' C '+price(c.close)+' · '+compact(c.volume);
    }
    return stamp(samples[i][0])+' · '+price(samples[i][1]);
  }
  function draw(){
    if(!ctx)return;
    const g=geometry(),dpr=window.devicePixelRatio || 1;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
    ctx.font='11px ui-monospace,SFMono-Regular,Menlo,monospace';ctx.textBaseline='middle';
    const shade=(start,end,fill,labels)=>{
      const a=g.x(Math.max(start,from)),b=g.x(Math.min(end,until));
      ctx.fillStyle=fill;ctx.fillRect(a,g.top-14,b-a,g.bottom-g.top+14);
      const label=labels.find(text=>ctx.measureText(text).width<=b-a-6);
      if(label){ctx.fillStyle='#9db0c9';ctx.textAlign='center';ctx.fillText(label,(a+b)/2,g.top-7);}
    };
    shade(pin-3*hour,pin,'rgba(255,122,69,.12)',['3 h before','before']);
    shade(pin,pin+3*hour,'rgba(94,200,255,.10)',['3 h after','after']);
    ctx.strokeStyle='#1d3150';ctx.lineWidth=1;ctx.textAlign='left';
    for(let k=0;k<=3;k++){
      const value=low+(high-low)*k/3,at=g.y(value);
      ctx.beginPath();ctx.moveTo(g.left,at);ctx.lineTo(g.right,at);ctx.stroke();
      ctx.fillStyle='#9db0c9';ctx.fillText(price(value,5),g.right+6,at);
    }
    ctx.textAlign='center';
    for(let t=from;t<=until;t+=(W<480?6:3)*hour){
      ctx.fillStyle='#9db0c9';ctx.fillText(hhmm(t),Math.min(Math.max(g.x(t),22),g.right-18),H-10);
    }
    if(bars){
      const width=Math.max(1,(g.x(from+step)-g.x(from))*.72);
      for(const c of bars){
        const center=g.x(c.time+step/2),up=c.close>=c.open,color=up?'#2ebd85':'#f6465d';
        if(most>0){
          const top=g.bottom-c.volume/most*(g.bottom-g.volumeTop);
          ctx.fillStyle=up?'rgba(46,189,133,.35)':'rgba(246,70,93,.35)';ctx.fillRect(center-width/2,top,width,g.bottom-top);
        }
        ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(center,g.y(c.high));ctx.lineTo(center,g.y(c.low));ctx.stroke();
        const body=[g.y(c.open),g.y(c.close)];
        ctx.fillStyle=color;ctx.fillRect(center-width/2,Math.min(...body),width,Math.max(1,Math.abs(body[0]-body[1])));
      }
    }else{
      ctx.strokeStyle='#5ec8ff';ctx.lineWidth=2;ctx.beginPath();
      samples.forEach(([time,value],i)=>i?ctx.lineTo(g.x(time),g.y(value)):ctx.moveTo(g.x(time),g.y(value)));
      ctx.stroke();ctx.lineWidth=1;
    }
    ctx.strokeStyle='#ff7a45';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(g.x(pin),g.top-14);ctx.lineTo(g.x(pin),g.bottom);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#ff7a45';ctx.textAlign=g.x(pin)>W*.7?'right':'left';
    ctx.fillText(' Story '+hhmm(pin)+(W<480?' ':' UTC '),g.x(pin),g.top+8);
    const at=g.x(bars?timeOf(index)+step/2:timeOf(index));
    ctx.strokeStyle='rgba(232,238,247,.55)';ctx.beginPath();ctx.moveTo(at,g.top);ctx.lineTo(at,g.bottom);ctx.stroke();
    readout.textContent=describe(index);
    range.value=String(index);range.setAttribute('aria-valuetext',describe(index));
  }
  function resize(){
    const width=Math.round(canvas.clientWidth);
    if(!width)return;
    W=width;H=Math.round(Math.min(380,Math.max(230,W*.5)));
    const dpr=window.devicePixelRatio || 1;
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);canvas.style.height=H+'px';
    draw();
  }
  function nearest(event){
    const rect=canvas.getBoundingClientRect(),g=geometry();
    const target=(event.clientX-rect.left)/rect.width*W;
    let best=0;
    for(let i=1;i<series.length;i++)if(Math.abs(g.x(timeOf(i))-target)<Math.abs(g.x(timeOf(best))-target))best=i;
    index=best;draw();
  }
  canvas.onpointerdown=nearest;
  canvas.onpointermove=event=>{if(event.pointerType==='mouse' || event.buttons)nearest(event);};
  range.oninput=()=>{index=Number(range.value);draw();};
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(resize);
    observer.observe(canvas);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  }
  requestAnimationFrame(resize);
  return box;
}

// The move in the three hours before publication against the three hours after, and since.
export function renderMoves(host,report){
  host.replaceChildren(make('h4','What the market did'));
  const moves=report.moves;
  if(!moves){host.append(make('p','There are too few market observations around publication to measure the move.'));return;}
  const verdict={
    before:Math.round(moves.shareBefore*100)+'% of the combined absolute price change was before publication',
    after:Math.round((1-moves.shareBefore)*100)+'% of the combined absolute price change was after publication',
    flat:'Little movement either side of the story',
  }[moves.lead] ?? 'Not enough samples on both sides to compare';
  const chip=make('p',moves.lead && !moves.after.closed?'So far · '+verdict:verdict);chip.className='lead-chip'+(moves.lead==='before'?' early':'');
  const list=make('dl');
  const row=(label,value,note)=>{
    const term=make('dt',label),detail=make('dd',value);
    if(note)term.append(make('small',note));
    list.append(term,detail);
  };
  const span=(a,b)=>a && b?hhmm(a[0])+'–'+hhmm(b[0])+' UTC':'samples missing';
  row('3 hours before',percent(moves.before.change),span(moves.before.from,moves.before.to));
  row(moves.after.closed?'3 hours after':'After, so far',percent(moves.after.change),span(moves.after.from,moves.after.to));
  row('Since the story',percent(moves.since.change),moves.since.to?'to '+stamp(moves.since.to[0]):'');
  const basis=report.market.kind==='pool'?'SOL/USDC pool price on Solana, five-minute closes.':'Global price across all markets from CoinGecko.';
  host.append(chip,list,make('small',basis+' Under 0.25% combined counts as little movement. Price movement alone does not establish a cause.'));
}

// The largest trades within an hour of publication, from the selected SOL/USDC pool.
export function renderTape(host,report){
  host.replaceChildren();
  if(report.market.kind!=='pool'){
    host.append(make('p','This story’s asset has no Solana pool chart, so its price above is the global aggregate. The scheduled SOL/USDC check, when there is one, covers trading on Solana.'));
    return;
  }
  const tape=report.tape;
  if(!tape){host.append(make('p','The on-chain trade feed is unavailable right now.'));return;}
  const reach={partial:' CoinGecko’s recent trade feed covers only part of this window.',
    none:' CoinGecko’s recent trade response does not reach this window.',
    unknown:' The response did not establish complete coverage.'}[tape.coverage] ?? '';
  const scope='Trades of '+compact(tape.minimum)+' or more returned for the pool within an hour of publication, largest first.';
  if(!tape.trades.length){
    host.append(make('p',(tape.coverage==='none'?'':'No trades of '+compact(tape.minimum)+' or more in the available part of the window.')+reach));
    return;
  }
  const table=make('table'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const title of ['Time (UTC)','vs story','Trade','Value','Transaction'])head.append(make('th',title));
  for(const trade of tape.trades){
    const tr=body.insertRow(),gap=Math.round((trade.time-report.publication)/minute);
    tr.insertCell().textContent=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(trade.time);
    tr.insertCell().textContent=gap===0?'at publication':Math.abs(gap)+' min '+(gap<0?'before':'after');
    const side=tr.insertCell();
    side.textContent=(trade.side==='buy'?'Bought ':'Sold ')+amount(trade.sol)+' SOL';side.className=trade.side;
    tr.insertCell().textContent=compact(trade.usd);
    tr.insertCell().append(link('Solana Explorer','https://explorer.solana.com/tx/'+trade.signature));
  }
  const scroll=make('div');scroll.className='table-scroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','Largest trades around publication');
  scroll.append(table);
  host.append(make('p',scope+reach),scroll,link('On-chain trades via GeckoTerminal','https://www.geckoterminal.com/solana/pools/'+report.market.pool));
}
