import {coverageList,bracket} from './coverage.js';
const make=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
const usd=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:8});
const date=time=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(time)+' UTC';

function coverageOnly(coverage) {
  const host=make('div','Checking recent coverage…');
  coverage.load().then(data=>host.replaceChildren(coverageList(data,coverage)))
    .catch(()=>{host.textContent='News is unavailable.';});
  return host;
}

// Each selectable point is an observation returned by the provider.
export function timeline(points,{bars=false,gapMs,onExplain,coverage}) {
  const box=make('div'); box.className='timeline';
  if (points.length<2 && !(bars && points.length===1)) {
    box.append(make('p','There are too few observations to draw this chart.'));
    if(coverage)box.append(coverageOnly(coverage));
    return box;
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
  // Orthographic projection: time and value stay on the front plane. Depth is a display setting.
  const toolbar=make('div');toolbar.className='depth-switch';
  const modes=['Flat','3D'].map(label=>{
    const button=make('button',label);
    button.onclick=()=>{depth=label==='3D';draw(index);};
    toolbar.append(button);return button;
  });
  toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Chart projection');
  box.insertBefore(toolbar,chart);
  const W=900,H=190,left=14,right=W-38,top=25,bottom=H-19;
  const x=t=>bars?left+(t-first+1800000)/(last-first+3600000)*(right-left):left+(t-first)/(last-first)*(right-left);
  const y=v=>high===low?(top+bottom)/2:bottom-(v-low)/(high-low)*(bottom-top);
  let depth=true;
  chart.width=W*2;chart.height=H*2;
  const ctx=chart.getContext('2d');
  const segments=[];
  for(const [i,[time,value]] of points.entries()){
    if(!i || time-points[i-1][0]>gapMs) segments.push([]);
    segments.at(-1).push([x(time),y(value)]);
  }
  function path(coords,fill,stroke) {
    ctx.beginPath();ctx.moveTo(...coords[0]);
    for(let i=1;i<coords.length;i++)ctx.lineTo(...coords[i]);
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}
  }
  let events=[];
  function draw(next) {
    index=next;range.value=String(index);
    const [t,v]=points[index];
    readout.textContent=usd(v);stamp.textContent=date(t);
    range.setAttribute('aria-valuetext',unit+' '+usd(v)+' at '+date(t));
    modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(Boolean(i)===depth)));
    if(!ctx)return;
    ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,W,H);
    const dx=depth?17:0, dy=depth?12:0;
    const tones=bars?['#a98aff','#905cff','#513897']:['#83fff0','#20cfc6','#2278bf'];
    ctx.lineJoin='round';ctx.lineWidth=1;
    path([[left,bottom],[right,bottom],[right+dx,bottom-dy],[left+dx,bottom-dy]],'#19394b');
    for(const level of [top,(top+bottom)/2,bottom]){
      path([[left,level],[left+dx,level-dy],[right+dx,level-dy]],null,'#406174');
    }
    for(let n=0;n<=8;n++){
      const gx=left+n*(right-left)/8;
      path([[gx,bottom],[gx+dx,bottom-dy],[gx+dx,top-dy]],null,'#2b485a');
    }
    const face=ctx.createLinearGradient(0,top,0,bottom);
    face.addColorStop(0,tones[1]);face.addColorStop(1,bars?'#4c398f':'#155581');
    if(bars){
      const width=(right-left)/points.length*.66;
      const side=Math.min(dx,width*.34),lift=side*.7;
      for(const [time,value] of points){
        if(value===0)continue;
        const l=x(time)-width/2,r=l+width,h=y(value);
        const selected=time===t;
        path([[l,h],[r,h],[r,bottom],[l,bottom]],selected?'#eaa448':face);
        if(depth){
          path([[r,h],[r+side,h-lift],[r+side,bottom-lift],[r,bottom]],selected?'#9e612f':tones[2]);
          path([[l,h],[l+side,h-lift],[r+side,h-lift],[r,h]],selected?'#ffdc9b':tones[0]);
        }
      }
    }else{
      for(const seg of segments){
        const [x0]=seg[0], [xn,yn]=seg.at(-1);
        if(depth){
          const back=seg.map(([px,py])=>[px+dx,py-dy]);
          path([...seg,...back.reverse()],tones[1]);
          path([[xn,yn],[xn+dx,yn-dy],[xn+dx,bottom-dy],[xn,bottom]],tones[2]);
        }
        path([[x0,bottom],...seg,[xn,bottom]],face);
        ctx.lineWidth=2.4;path(seg,null,tones[0]);
        if(seg.length===1){ctx.fillStyle=tones[0];ctx.fillRect(x0-1,yn-1,2,2);}
      }
    }
    for(const event of events){
      const at=x(event.time);
      path([[at-4,6],[at+4,6],[at,12]],'#ffe0a0');
    }
    ctx.lineWidth=1;ctx.setLineDash([4,4]);path([[x(t),top],[x(t),bottom]],null,'#fff7d1');ctx.setLineDash([]);
    ctx.fillStyle='#ffe0a0';ctx.beginPath();ctx.arc(x(t),y(v),4.5,0,Math.PI*2);ctx.fill();
  }
  function inspect(event){
    const rect=chart.getBoundingClientRect(),target=(event.clientX-rect.left)/rect.width*W;
    let nearest=0;
    for(let i=1;i<points.length;i++) if(Math.abs(x(points[i][0])-target)<Math.abs(x(points[nearest][0])-target)) nearest=i;
    draw(nearest);
  }
  range.oninput=()=>draw(Number(range.value));
  chart.onpointerdown=event=>{
    const rect=chart.getBoundingClientRect(),px=event.clientX-rect.left,py=event.clientY-rect.top;
    if(events.length && py<=Math.max(14,rect.height*0.11)){
      const distance=story=>Math.abs(px-x(story.time)/W*rect.width);
      const hit=events.reduce((a,b)=>distance(a)<=distance(b)?a:b);
      if(distance(hit)<=10){
        const link=[...box.querySelectorAll('.related-media a')].find(a=>a.href===hit.url);
        if(link){const drawer=link.closest('details');if(drawer)drawer.open=true;draw(bracket(points,hit.time,gapMs).before);link.focus();return;}
      }
    }
    inspect(event);
  };
  chart.onpointermove=e=>{if(e.pointerType==='mouse' || e.buttons) inspect(e);};
  if(onExplain){
    const button=make('button','Ask Vision about this point');
    button.onclick=()=>onExplain(points[index],points[0]);box.append(button);
  }
  if(coverage){
    const media=make('div','Checking recent coverage…');
    box.append(media);
    coverage.load().then(data=>{
      const cutoff=Date.parse(data.retrieved)-Number(coverage.days)*86400000;
      events=data.stories.filter(story=>story.time>=cutoff).slice(0,5).filter(story=>bracket(points,story.time,gapMs));
      draw(index);
      media.replaceChildren(coverageList(data,{...coverage,points,onSelect:(i,story)=>{
        draw(i);range.focus({preventScroll:true});header.scrollIntoView({block:'nearest'});
        stamp.textContent+=' · story published '+date(story.time);
      }}));
    }).catch(()=>{media.textContent='News is unavailable. The price chart can still be explored.';});
  }
  draw(index);return box;
}

export function priceExplorer(rows,{request,explain,state}) {
  const panel=make('section');panel.className='explorer';
  const heading=make('h3','Explore a price'),controls=make('div');controls.className='chart-controls';
  const picker=make('select');picker.setAttribute('aria-label','Coin to chart');
  for(const row of rows) picker.add(new Option(row.name,row.id));
  if(rows.some(r=>r.id===state.coin)) picker.value=state.coin;
  const periods=[['1','Last 24 hours'],['7','Last 7 days']].map(([days,label])=>{
    const button=make('button',label);button.onclick=()=>{state.days=days;load();};return button;
  });
  controls.append(picker,...periods);panel.append(heading,controls);
  const content=make('div');panel.append(content);let version=0;
  async function load(){
    const turn=++version,coin=picker.value,days=state.days;
    const name=picker.selectedOptions[0].textContent;
    const coverage={name,days,collapsed:true,load:()=>request('/api/coverage?coin='+encodeURIComponent(coin))};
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
      content.append(timeline(points,{coverage,gapMs:days==='1'?15*60000:3*3600000,onExplain:([t,v],[t0,v0])=>{
        explain('Explain this '+name+' price point.',{coin,title:name+' was '+usd(v)+' at '+date(t)+'.',
          detail:t===t0?'This is the first observation in the selected chart.':'The first price shown was '+usd(v0)+' at '+date(t0)+'. The difference is '+usd(v-v0)+' per coin.',sources:result.sources,retrieved:result.retrieved});
      }}));
      const source=make('details');source.append(make('summary','Chart source'),make('p','CoinGecko · retrieved '+result.retrieved),make('code',result.sources[0]));content.append(source);
    }catch(error){if(turn===version){content.replaceChildren(make('p',error.message));const retry=make('button','Retry chart');retry.onclick=load;content.append(retry,coverageOnly(coverage));}}
  }
  picker.onchange=load;load();return panel;
}
