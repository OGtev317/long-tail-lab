import {pulseData} from './pulse-data.js';

const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const tones=['#176a73','#695293'];
const number=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const utc=seconds=>new Date(seconds*1000).toISOString().replace('T',' ').replace(/\.000Z$/,' UTC');
const stamp=seconds=>utc(seconds).slice(11,16);
function svg(tag,attrs={},text){
  const part=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs)) part.setAttribute(key,String(value));
  if(text!==undefined)part.textContent=text;
  return part;
}

export function pulseChart(record,editionUrl) {
  const data=pulseData(record);
  if(!data)return null;
  const {window:w,hours,priceIndex,peak}=data;
  const {inputs,result}=record, pools=result.pools;
  const host=node('section','');host.className='pulse';
  host.append(node('h3','Market pulse'),node('p','SOL/USDC · hourly observations · UTC'));
  const chart=svg('svg',{viewBox:'0 0 440 244',width:'100%',role:'group','aria-label':'Hourly SOL prices, volume by pool and source pins'});
  const left=48,right=425, x=t=>left+(t-w.beforeStart)/(w.afterEnd-w.beforeStart)*(right-left);
  const bin=x(w.beforeStart+3600)-left, amountWidth=bin*.68;
  const evidence=node('div',''),readout=node('p','Select a mark to inspect its source.');
  readout.className='pulse-readout';
  function inspect(mark,id,label){
    const a=svg('a',{href:'#'+id,'aria-label':label});
    a.append(svg('title',{},label),mark);
    const preview=()=>{readout.textContent=label;};
    a.addEventListener('pointerenter',preview);a.addEventListener('focus',preview);
    a.addEventListener('click',()=>{document.getElementById(id).open=true;preview();});
    chart.append(a);
  }
  function source(id,label){
    const detail=node('details','');detail.id=id;
    detail.append(node('summary',label));
    const citation=node('a','Link to this evidence in edition '+record.edition);
    citation.href=editionUrl+'#'+id;
    detail.append(citation);evidence.append(detail);
    return detail;
  }
  const names=pools.map(p=>p.venue+' · '+p.address.slice(-5));
  const valid=hours.flatMap(h=>h.price?[h.price]:[]);
  const low=valid.length?Math.min(...valid.map(c=>c.low)):0;
  const high=valid.length?Math.max(...valid.map(c=>c.high)):0;
  const y=n=>high===low?72:111-(n-low)/(high-low)*77;
  const compact=n=>n.toLocaleString('en-US',{notation:'compact',maximumFractionDigits:1});
  for(const [py,label] of [[34,valid.length?number(high):''],[111,valid.length?number(low):''],[156,compact(peak)],[216,'0']]){
    chart.append(svg('line',{x1:left,x2:right,y1:py,y2:py,stroke:'#d6dfda'}),svg('text',{x:left-4,y:py+4,'text-anchor':'end','font-size':10},label));
  }
  chart.append(svg('text',{x:left,y:20,'font-size':12},'SOL price · USD'),svg('text',{x:left,y:145,'font-size':12},'Volume · USD'));
  if(w.beforeEnd<w.afterStart){
    chart.append(svg('rect',{x:x(w.beforeEnd),y:28,width:bin,height:188,fill:'#68717c',opacity:.10}));
  }
  const pub=inputs.story.time/1000, pubId='pulse-publication',pubX=x(pub);
  chart.append(svg('line',{x1:pubX,x2:pubX,y1:25,y2:216,stroke:'#ad631c','stroke-dasharray':'3 4'}));
  const pubDetail=source(pubId,'Publication · '+utc(pub));
  const article=node('a',inputs.story.title);article.href=inputs.story.url;
  pubDetail.append(node('p',inputs.story.publisher),article,node('p','The pin marks publication time. The article and pool observations have separate sources.'));
  inspect(svg('path',{d:'M '+(pubX-6)+' 24 h 12 l -6 9 z',fill:'#ad631c'}),pubId,inputs.story.publisher+' published “'+inputs.story.title+'” at '+utc(pub));
  let prev;
  for(const h of hours){
    const start=x(h.time),end=x(h.time+3600),mid=(start+end)/2;
    const id='pulse-'+h.time, span=stamp(h.time)+'–'+stamp(h.time+3600)+' UTC';
    const detail=source(id,span+' · '+number(h.total)+' combined');
    detail.append(node('p',utc(h.time)+' to '+utc(h.time+3600)+' · '+(h.time<w.beforeEnd?'Before publication':'After publication')));
    if(h.price){
      const {close,low,high}=h.price;
      const label=span+' · '+names[priceIndex]+' · SOL close '+number(close)+' · range '+number(low)+' to '+number(high);
      chart.append(svg('rect',{x:start,y:y(high),width:bin,height:Math.max(.8,y(low)-y(high)),fill:'#397f83',opacity:.19}));
      if(prev?.price && prev.time+3600===h.time)chart.append(svg('line',{x1:start,x2:end,y1:y(prev.price.close),y2:y(close),stroke:'#185961','stroke-width':2}));
      inspect(svg('circle',{cx:end,cy:y(close),r:4.5,fill:'#185961',stroke:'white'}),id,label);
      detail.append(node('p',label));
    }
    prev=h;
    let bottom=216;
    h.volumes.forEach((value,i)=>{
      const height=peak>0?value/peak*60:0;
      const label=names[i]+' · '+span+' · '+number(value)+' traded';
      if(height>0) inspect(svg('rect',{x:mid-amountWidth/2,y:bottom-height,width:amountWidth,height,fill:tones[i]}),id,label);
      bottom-=height;
      const capture=inputs.charts.find(c=>c.path.startsWith('/onchain/networks/solana/pools/'+pools[i].address+'/'));
      detail.append(node('p',label),node('code',capture.path),node('small','Retrieved '+utc(capture.retrievedAt/1000)));
      const address=new URL(editionUrl);
      address.pathname='/hour';address.searchParams.set('pool',pools[i].address);
      address.searchParams.set('hour',h.time);
      const link=node('a','Inspect this hour · '+names[i]);
      link.href=address.href;link.className='inspect-trades';detail.append(link);
    });
    if(h.total===peak && peak>0){
      inspect(svg('circle',{cx:mid,cy:bottom-5,r:4,fill:'#fff',stroke:'#293f48','stroke-width':2}),id,'Highest combined volume in the sampled hours · '+span+' · '+number(peak));
    }
  }
  chart.append(svg('text',{x:left,y:236,'font-size':11},stamp(w.beforeStart)+' UTC'),
    svg('text',{x:right,y:236,'font-size':11,'text-anchor':'end'},stamp(w.afterEnd)+' UTC'));
  host.append(chart,readout);
  host.append(node('p',priceIndex<0?'Price unavailable for these sampled hours.':
    'Line and shading show the hourly close and high–low range from '+names[priceIndex]+'.'));
  const legend=node('p','Volume by pool · ');
  names.forEach((name,i)=>{
    const swatch=svg('svg',{width:12,height:12,'aria-hidden':'true'});swatch.append(svg('rect',{width:12,height:12,fill:tones[i]}));
    legend.append(swatch,' '+name+(i?'':' / '));
  });
  host.append(legend,node('small','Triangle: article published. Ring: busiest sampled hour, including ties.'+
    (w.beforeEnd<w.afterStart?' The gray interval is excluded from both windows.':'')),
    evidence);
  return host;
}
