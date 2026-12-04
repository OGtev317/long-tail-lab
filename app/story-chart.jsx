'use client';
import {useEffect,useMemo,useState} from 'react';
import {candleText,hhmm,hour,pointText,price,step} from './desk-model';

// Candles (or global price samples) six hours either side of publication, the three-hour windows
// shaded and the story pinned at its publication minute. A chosen candle stays chosen across refreshes.
export function StoryChart({report}){
  const bars=report.candles,samples=report.points,series=bars ?? samples;
  // The canvas element, kept in state: it appears only once there is something to draw.
  const [canvas,setCanvas]=useState(null);
  const [size,setSize]=useState(null);
  const [picked,setPicked]=useState(null);
  const timeOf=i=>bars?bars[i].time:samples[i][0];
  const index=useMemo(()=>{
    if(!series?.length)return 0;
    const found=picked===null?-1:series.findIndex((_,i)=>timeOf(i)===picked);
    return found<0?series.length-1:found;
  },[series,picked]); // eslint-disable-line react-hooks/exhaustive-deps

  const scale=useMemo(()=>{
    if(!series?.length)return null;
    const lows=bars?bars.map(c=>c.low):samples.map(p=>p[1]),highs=bars?bars.map(c=>c.high):samples.map(p=>p[1]);
    let low=Math.min(...lows),high=Math.max(...highs);
    const pad=(high-low)*.08 || high*.002;
    return {low:low-pad,high:high+pad,most:bars?Math.max(0,...bars.map(c=>c.volume)):0};
  },[series]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(()=>{
    if(!canvas || typeof ResizeObserver!=='function')return;
    const resize=()=>{
      const width=Math.round(canvas.clientWidth);
      if(width)setSize({W:width,H:Math.round(Math.min(380,Math.max(230,width*.5)))});
    };
    const observer=new ResizeObserver(resize);
    observer.observe(canvas);resize();
    return ()=>observer.disconnect();
  },[canvas]);

  const geometry=()=>{
    const {W,H}=size,{low,high}=scale,{from,until}=report;
    const right=W-62,top=26,priceBottom=bars?Math.round(H*.72):H-30;
    return {W,H,left:8,right,top,priceBottom,volumeTop:priceBottom+12,bottom:H-24,
      x:time=>8+(time-from)/(until-from)*(right-8),y:value=>priceBottom-(value-low)/(high-low)*(priceBottom-top)};
  };

  useEffect(()=>{
    const ctx=canvas?.getContext('2d');
    if(!ctx || !size || !scale)return;
    const dpr=window.devicePixelRatio || 1,g=geometry(),{W,H}=g,{from,until,publication:pin}=report;
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);canvas.style.height=H+'px';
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
      const value=scale.low+(scale.high-scale.low)*k/3,at=g.y(value);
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
        if(scale.most>0){
          const top=g.bottom-c.volume/scale.most*(g.bottom-g.volumeTop);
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
  }); // Redraws after every render: size, report and the chosen candle all feed the picture.

  if(!series || series.length<2){
    return <div className="story-chart"><p>There are too few market observations around this story to draw a chart.</p></div>;
  }
  const describe=i=>bars?candleText(bars[i]):pointText(samples[i]);
  const choose=event=>{
    if(!size || !canvas)return;
    const rect=canvas.getBoundingClientRect(),g=geometry();
    const target=(event.clientX-rect.left)/rect.width*g.W;
    let best=0;
    for(let i=1;i<series.length;i++)if(Math.abs(g.x(timeOf(i))-target)<Math.abs(g.x(timeOf(best))-target))best=i;
    setPicked(timeOf(best));
  };
  return (
    <div className="story-chart">
      <p className="chart-readout" aria-hidden="true">{describe(index)}</p>
      <canvas ref={setCanvas} aria-hidden="true" onPointerDown={choose}
        onPointerMove={event=>{if(event.pointerType==='mouse' || event.buttons)choose(event);}} />
      <input type="range" min="0" max={series.length-1} value={index}
        aria-label={bars?'Step through five-minute candles':'Step through price samples'} aria-valuetext={describe(index)}
        onChange={event=>setPicked(timeOf(Number(event.target.value)))} />
    </div>
  );
}
