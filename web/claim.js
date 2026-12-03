import {windowLabel} from './coverage.js';
import {pulseChart} from './pulse.js';
import {timeline as promiseTimeline,usualSection,logSection,planNote} from './follow.js';
const report = document.getElementById('claim-report');
const status = document.getElementById('claim-status');
const usd = n => n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const utc = ms => new Date(ms).toISOString().replace('T',' ').replace(/\.\d{3}Z$/,' UTC');
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
function download(name,type,contents) {
  const link = node('a',name);
  link.href = URL.createObjectURL(new Blob([contents],{type}));
  link.download = name;
  return link;
}
function show({inputs,result,edition,latest,retrying,next,correction,methodUpdate,log}) {
  for(const a of report.querySelectorAll('a[download]')) URL.revokeObjectURL(a.href);
  report.replaceChildren();
  const {story} = inputs, {asset,window,pools} = result;
  document.querySelector('h1').textContent = 'How did trading change in two SOL/USDC pools?';
  const source = node('a',story.title);
  source.href = story.url; source.rel = 'noreferrer';
  report.append(node('small','Related story · '+story.publisher+' · '+utc(story.time)),source);
  report.append(promiseTimeline({articleTime:story.time,status:result.status,next,plan:inputs.plan},Date.now()));
  const timing = planNote(inputs.plan);
  if (timing) report.append(timing);
  const complete = ['rose','fell','flat'].includes(result.status);
  status.textContent = complete?'Reproducible from CoinGecko data':'Volume comparison unavailable';
  let finding;
  if (result.status === 'pending') finding = next===null ? 'This follow-up closed without a completed check.' :
    'The after-publication window closes at '+utc(window.afterEnd*1000)+'. Vision checks automatically while the follow-up is active.';
  else if (!complete) finding = 'Insufficient coverage. Both selected pools need all six hourly observations.';
  else {
    finding = 'Across the two sampled pools, trading volume '+({rose:'rose',fell:'fell',flat:'was unchanged'}[result.status])+
      ' from '+usd(result.before)+' to '+usd(result.after)+'.';
    if (result.status === 'rose') {
      const [leader,other] = [...pools].sort((a,b)=>b.change-a.change);
      if(other.change<=0) finding += ' Only '+leader.name+' ('+leader.venue+') recorded an increase.';
      else if(leader.change>other.change) finding += ' Both pools rose. '+leader.name+' ('+leader.venue+') accounted for '+
        (100*leader.shareOfGains).toFixed(1)+'% of the gains.';
      else finding += ' Both pools increased by the same amount.';
    }
  }
  report.append(node('h2',finding),node('p','This measures trading around publication. The figures alone cannot establish why traders acted or verify other claims in the article.'),
  );
  const periods=node('div','');periods.className='window-pair';
  for(const [label,start,end] of [['3 hours before',window.beforeStart,window.beforeEnd],['3 hours after',window.afterStart,window.afterEnd]]){
    const period=node('div','');period.append(node('strong',label),node('small',windowLabel(start,end)));
    periods.append(period);
  }
  report.append(periods);
  if(window.beforeEnd!==window.afterStart)report.append(node('small','The hour containing publication is excluded from both periods.'));
  const usual=usualSection(result,story.time);
  if(usual) report.append(usual);
  const chart=pulseChart({inputs,result,edition},location.origin+'/claim?id='+id+'&v='+edition);
  if(chart) report.append(chart);
  report.append(
    node('h3','Pools and calculation'),node('p',asset.name+' · story asset mint'),node('code',asset.mint),
    node('p','Selection uses the two highest-reserve pools containing the exact wrapped SOL and USDC mints on the first wrapped SOL pool page. Later checks reuse the original pair of pools. Historical pool rankings may differ. Each change equals after minus before. Share of gains divides a pool’s positive change by the sum of positive changes.'));
  const maxVolume=Math.max(0,...pools.flatMap(p=>p.reason?[]:[p.before,p.after]));
  for (const p of pools) {
    const section = document.createElement('section');
    section.append(node('h4',p.name+' · '+p.venue),node('code',p.address));
    if (p.reason) section.append(node('p',p.reason));
    else {
      for(const [label,value] of [['Before',p.before],['After',p.after]]){
        const line=node('div','');line.className='claim-volume';
        const meter=document.createElement('meter');meter.min=0;meter.max=maxVolume || 1;meter.value=value;
        meter.setAttribute('aria-hidden','true');
        line.append(node('span',label),meter,node('strong',usd(value)));section.append(line);
      }
      section.append(node('p','Change '+usd(p.change)));
      if (complete && p.shareOfGains!==null) section.append(node('small','Share of gains '+(p.shareOfGains*100).toFixed(1)+'%'));
    }
    report.append(section);
  }
  const evidence = document.createElement('details');
  evidence.append(node('summary','How this was calculated · sources and hourly inputs'));
  for (const capture of [inputs.discovery,...inputs.charts].filter(Boolean)) {
    evidence.append(node('p','CoinGecko · retrieved '+utc(capture.retrievedAt)),node('code',capture.path));
    if (capture.error) evidence.append(node('p',capture.error));
    else if(capture.data?.data?.attributes?.ohlcv_list) {
      for (const row of capture.data.data.attributes.ohlcv_list) {
        if (Array.isArray(row) && Number.isSafeInteger(row[0]) && Number.isFinite(row[5]))
          evidence.append(node('p',utc(row[0]*1000)+' · '+usd(row[5])));
      }
    }
  }
  const record = {inputs,result};
  report.append(evidence,node('small','Snapshot started '+utc(inputs.startedAt)+' · Formula '+inputs.formula));
  report.append(node('p','Edition '+edition+' · '+(complete?'Published finding':result.status==='pending'?'Waiting for the window to close':'Coverage check')));
  if(correction) report.append(node('p','Correction to edition '+(edition-1)+'. The recorded pool observations changed on recheck. The previous edition retains the earlier observations.'));
  if(retrying) report.append(node('p','Latest data request failed. Showing the saved evidence.'));
  if(methodUpdate) report.append(node('p','Edition '+edition+' adds the comparison with the previous seven days. Edition '+(edition-1)+' keeps its original method.'));
  if(next && !complete && result.status!=='pending') report.append(node('small','Next scheduled check '+utc(next)));
  const promises=logSection(log);
  if(promises) report.append(promises);
  const copy = document.createElement('html');
  const head = document.createElement('head');
  const charset = document.createElement('meta');charset.setAttribute('charset','utf-8');
  head.append(charset,node('title',document.querySelector('h1').textContent),node('style','body{font:16px/1.55 system-ui;max-width:50em;margin:2em auto;padding:1em}code{overflow-wrap:anywhere}article>a,small{display:block}'));
  const body = document.createElement('body');
  const archived=document.querySelector('article').cloneNode(true);
  for(const link of archived.querySelectorAll('.pulse details a[href*="#pulse-"]')){
    link.href=link.hash;
    link.textContent='Evidence in this snapshot';
  }
  for(const detail of archived.querySelectorAll('.pulse details')) detail.open=true;
  archived.querySelector('.pulse-readout')?.remove();
  for(const link of archived.querySelectorAll('.inspect-trades'))link.remove();
  body.append(archived);copy.append(head,body);
  const links = document.createElement('p');
  links.append(download('vision-claim.html','text/html;charset=utf-8','<!doctype html>'+copy.outerHTML),' · ',
    download('vision-evidence.json','application/json',JSON.stringify(record,null,2)));
  report.append(node('h3','Save this snapshot'),links);
  const history=document.createElement('nav');
  history.setAttribute('aria-label','Saved editions');
  for(let v=1;v<=latest;v++){
    const link=node('a','Edition '+v);
    link.href='/claim?id='+id+'&v='+v;
    if(v===edition)link.setAttribute('aria-current','page');
    history.append(link,' ');
  }
  report.append(history);
}
const params=new URLSearchParams(location.search);
const id=encodeURIComponent(params.get('id') || '');
const version=params.get('v');
let displayed='';
const path='/api/claim?id='+id+(version===null?'':'&v='+encodeURIComponent(version));
async function load(){
  try {
    const response=await fetch(path,{headers:{'X-Pool-Brief':'desk'}});
    const data=await response.json();
    if(!response.ok) throw Error(data.error || 'Claim check unavailable.');
    if(data.queued) {
      status.textContent=data.closed?'This follow-up closed without a completed check.':'Queued for the next scheduled check.';
      const timing=planNote(data.plan);
      report.replaceChildren(...(timing?[timing]:[]));
    }
    else {
      const identity=JSON.stringify([data.edition,data.latest,data.retrying,data.next]);
      if(displayed!==identity){
        show(data);displayed=identity;
        if(location.hash.startsWith('#pulse-')){
          const item=document.getElementById(location.hash.slice(1));
          if(item){item.open=true;item.scrollIntoView();}
        }
      }
    }
  }catch(error){status.textContent=error.message;}
  if(version===null) setTimeout(load,60000);
}
load();
