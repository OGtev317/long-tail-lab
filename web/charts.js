const make=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
const usd=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:8});
const date=time=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(time)+' UTC';

// Each selectable point is an observation returned by the provider.
export function timeline(points,{bars=false,gapMs,onExplain}) {
  const box=make('div'); box.className='timeline';
  if (points.length<2 && !(bars && points.length===1)) {
    box.append(make('p','There are too few observations to draw this chart.'));return box;
  }
  const unit=bars?'Hourly trading volume':'Price';
  const readout=make('strong'),stamp=make('span'),chart=make('canvas'),range=make('input');
  const axis=make('div');axis.className='chart-axis';
  axis.append(make('span',date(points[0][0])),make('span',date(points.at(-1)[0])));
  const header=make('div');header.className='chart-reading';header.append(readout,stamp);
  range.type='range';range.min='0';range.max=String(points.length-1);
  range.setAttribute('aria-label','Explore '+unit.toLowerCase()+' observations');
  chart.setAttribute('aria-hidden','true');
  const hint=make('p','Tap the chart or use the slider to inspect a point.');
  hint.className='chart-hint';
  box.append(header,chart,axis,range,hint);
  let index=points.length-1;
  const first=points[0][0],last=points.at(-1)[0],values=points.map(p=>p[1]);
  const low=bars?0:Math.min(...values),high=Math.max(...values);
  const extent=make('small',bars?'Bar height shows USD traded per hour.':'Price scale: '+usd(low)+' to '+usd(high)+'.');
  box.append(extent);
  const W=900,H=154,pad=8;
  const x=t=>bars?(t-first+1800000)/(last-first+3600000)*W:pad+(t-first)/(last-first)*(W-2*pad);
  const y=v=>high===low?H/2:H-pad-(v-low)/(high-low)*(H-pad*2);
  function draw(next) {
    index=next;range.value=String(index);
    const [t,v]=points[index];
    readout.textContent=usd(v);stamp.textContent=date(t);
    range.setAttribute('aria-valuetext',unit+' '+usd(v)+' at '+date(t));
    chart.width=W*2;chart.height=H*2;
    const ctx=chart.getContext('2d');if(!ctx)return;
    ctx.scale(2,2);ctx.strokeStyle='#dde6df';ctx.lineWidth=1;
    for(const level of [pad,H/2,H-pad]){ctx.beginPath();ctx.moveTo(0,level);ctx.lineTo(W,level);ctx.stroke();}
    if(bars){
      const width=W/points.length*.74;
      for(const [time,value] of points){ctx.fillStyle=time===t?'#193f35':'#82ad8e';ctx.fillRect(x(time)-width/2,y(value),width,H-pad-y(value));}
    }else{
      ctx.lineWidth=3;ctx.strokeStyle='#227654';ctx.lineJoin='round';ctx.beginPath();
      points.forEach(([time,value],i)=>{
        if(i===0 || time-points[i-1][0]>gapMs) ctx.moveTo(x(time),y(value));
        else ctx.lineTo(x(time),y(value));
      });ctx.stroke();
    }
    ctx.strokeStyle='#637e6f';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(x(t),0);ctx.lineTo(x(t),H);ctx.stroke();
    ctx.fillStyle='#163e32';ctx.beginPath();ctx.arc(x(t),y(v),5,0,Math.PI*2);ctx.fill();
  }
  function inspect(event){
    const rect=chart.getBoundingClientRect(),target=(event.clientX-rect.left)/rect.width*W;
    let nearest=0;
    for(let i=1;i<points.length;i++) if(Math.abs(x(points[i][0])-target)<Math.abs(x(points[nearest][0])-target)) nearest=i;
    draw(nearest);
  }
  range.oninput=()=>draw(Number(range.value));
  chart.onpointerdown=inspect;chart.onpointermove=e=>{if(e.pointerType==='mouse' || e.buttons) inspect(e);};
  if(onExplain){
    const button=make('button','Ask Vision about this point');
    button.onclick=()=>onExplain(points[index],points[0]);box.append(button);
  }
  draw(index);return box;
}

export function priceExplorer(rows,{request,explain,state}) {
  const panel=make('section');panel.className='explorer';
  const heading=make('h3','Explore a price'),controls=make('div');controls.className='chart-controls';
  const picker=make('select');picker.setAttribute('aria-label','Coin to chart');
  for(const row of rows) picker.add(new Option(row.name,row.id));
  if(rows.some(r=>r.id===state.coin)) picker.value=state.coin;
  const periods=[['1','24 hours'],['7','7 days']].map(([days,label])=>{
    const button=make('button',label);button.onclick=()=>{state.days=days;load();};return button;
  });
  controls.append(picker,...periods);panel.append(heading,controls);
  const content=make('div');panel.append(content);let version=0;
  async function load(){
    const turn=++version,coin=picker.value,days=state.days;
    const name=picker.selectedOptions[0].textContent;
    state.coin=coin;
    periods.forEach((b,i)=>b.setAttribute('aria-pressed',String(days===(i?'7':'1'))));
    content.textContent='Loading price history…';
    try{
      const result=await request('/api/history?'+new URLSearchParams({coin,days}));
      if(turn!==version)return;
      content.replaceChildren();
      const points=result.points;
      if(points.length>=2){
        const delta=(points.at(-1)[1]/points[0][1]-1)*100;
        const summary=make('p',name+' '+(delta===0?'held steady':(delta>0?'rose ':'fell ')+Math.abs(delta).toLocaleString('en-US',{maximumFractionDigits:3})+'%')+' between the first and last observations.');
        content.append(summary);
      }
      content.append(timeline(points,{gapMs:days==='1'?15*60000:3*3600000,onExplain:([t,v],[t0,v0])=>{
        explain('Explain this '+name+' price point.',{coin,title:name+' was '+usd(v)+' at '+date(t)+'.',
          detail:t===t0?'This is the first observation in the selected chart.':'The first price shown was '+usd(v0)+' at '+date(t0)+'. The difference is '+usd(v-v0)+' per coin.',sources:result.sources,retrieved:result.retrieved});
      }}));
      const source=make('details');source.append(make('summary','Chart source'),make('p','CoinGecko · retrieved '+result.retrieved),make('code',result.sources[0]));content.append(source);
    }catch(error){if(turn===version){content.replaceChildren(make('p',error.message));const retry=make('button','Retry chart');retry.onclick=load;content.append(retry);}}
  }
  picker.onchange=load;load();return panel;
}
