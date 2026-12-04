const utc=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
const stamp=time=>utc.format(time)+' UTC';
const percent=value=>new Intl.NumberFormat('en-US',{maximumFractionDigits:5,signDisplay:'exceptZero'}).format(value)+'%';
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:10});
const labels={matches:'Matches',differs:'Doesn’t match our data',unavailable:'Can’t check'};
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});

function link(label,url){
  const anchor=el('a',label);
  anchor.href=url;
  anchor.target='_blank';
  anchor.rel='noopener noreferrer';
  return anchor;
}

function addChecks(host,facts){
  for(const check of facts.checks){
    const item=el('p');
    const scope=!check.hours?'pre-publication snapshot':check.assumed?'24-hour comparison (window assumed)':check.hours+'-hour comparison';
    item.append(el('strong',check.assumed && check.status==='matches'?'Matches this comparison':labels[check.status]),
      document.createTextNode(' · “'+check.clause+'”'));
    if(check.status==='unavailable'){
      const reason=check.reason==='stale-publication' ?
        'Latest pre-publication sample was '+stamp(check.latestSample)+'. A verdict needs a sample within '+
          check.publicationTolerance/60000+' minutes of publication.' :
        'Too few comparable CoinGecko samples for the '+scope+'.';
      item.append(el('small',reason));
    }else{
      const value=check.hours?percent(check.observed)+' in '+check.label:check.label+' '+usd.format(check.observed);
      item.append(el('small',value+' · '+scope+'.'));
      const evidence=el('details');
      const sample=([time,amount])=>stamp(time)+' · '+usd.format(amount);
      evidence.append(el('summary','Samples and match threshold'),
        el('p',check.start?sample(check.start)+' → '+sample(check.end):sample(check.end)),
        el('p',check.hours?'A match moves in the stated direction and is within '+check.tolerance+' percentage points.':
          'A match is within '+usd.format(check.tolerance)+' of the stated figure.'),
        link('CoinGecko historical chart documentation','https://docs.coingecko.com/reference/coins-id-market-chart-range'),
        el('code',check.source));
      host.append(item,evidence);
      continue;
    }
    host.append(item);
  }
  if(facts.unassessed.length || !facts.checks.length){
    const rest=facts.checks.length?'“'+facts.unassessed.join('” · “')+'”':'No supported numerical market claim found in this headline.';
    const item=el('p');
    item.append(el('strong','Can’t check'),document.createTextNode(' · '+rest),
      el('small','This check uses headline text and CoinGecko market data. It cannot establish causes or confirm off-market events.'));
    host.append(item);
  }
}

export function renderReaction(host,reaction){
  let sentence='No SOL/USDC pool-volume check was scheduled for this headline.';
  if(reaction){
    const {usual,status}=reaction;
    if(usual?.status==='measured'){
      const position={above:'above',below:'below',within:'within'}[usual.after.position];
      sentence='In the three complete hours after publication, volume in the two sampled SOL/USDC pools was '+
        position+' its range for those UTC hours across '+usual.complete+' prior days.';
    }else if(['rose','fell','flat'].includes(status)){
      sentence='The two sampled SOL/USDC pools were measured. Too few comparable days for a usual-range verdict.';
    }else if(reaction.next===null){
      sentence='The scheduled SOL/USDC volume check closed without enough data.';
    }else{
      sentence='SOL/USDC volume check pending'+(Number.isFinite(reaction.next)?' · Next check '+stamp(reaction.next):'')+'.';
    }
  }
  host.replaceChildren(el('strong','Market reaction'),el('p',sentence));
  if(reaction)host.append(link('Open scheduled volume check','/claim?id='+encodeURIComponent(reaction.id)+
    (reaction.version && ['rose','fell','flat'].includes(reaction.status)?'&v='+reaction.version:'')));
}

export function renderHeadlineFacts(host,facts,reaction){
  host.replaceChildren(el('h4','Check this headline'));
  addChecks(host,facts);
  const volume=el('div');volume.className='fact-reaction';
  renderReaction(volume,reaction??facts.reaction);
  host.append(volume);
  if(facts.about){
    const about=el('details');about.className='fact-about';
    about.append(el('summary','About '+facts.about.name),el('p',facts.about.excerpt),
      link('Profile and description on CoinGecko',facts.about.url));
    host.append(about);
  }
}
