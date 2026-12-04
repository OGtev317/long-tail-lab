'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {StoryChart} from './story-chart';
import {acceptStories,chartSettled,factsView,feedArticles,liveStory,logoIds,marketFilters,movesView,observationView,pairLogoIds,
  reactionView,revisedStory,sourceLine,storyKey,storyQuery,storyTime,tapeView,waiting,wireStatus} from './desk-model';

async function request(path,signal){
  const response=await fetch(path,{headers:{'X-Pool-Brief':'desk'},signal});
  const result=await response.json();
  if(!response.ok)throw Error(result.error || 'Request failed.');
  return result;
}

function useVisible(){
  const [visible,setVisible]=useState(true);
  useEffect(()=>{
    const update=()=>setVisible(!document.hidden);
    update();document.addEventListener('visibilitychange',update);
    return ()=>document.removeEventListener('visibilitychange',update);
  },[]);
  return visible;
}

// Polls a desk endpoint while the page is visible. A response that fails `keep` leaves the last good one.
function usePolled(path,visible,every,keep=()=>true){
  const [state,setState]=useState({data:null,failed:false});
  useEffect(()=>{
    if(!visible)return;
    let live=true;
    const load=()=>request(path).then(data=>{if(live && keep(data))setState({data,failed:false});})
      .catch(()=>{if(live)setState(prior=>({...prior,failed:true}));});
    load();
    const timer=setInterval(load,every);
    return ()=>{live=false;clearInterval(timer);};
  },[path,visible,every]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

// One shared server poll feeds every reader through server-sent events while the page is visible.
function useWire(visible){
  const [wire,setWire]=useState({stories:[],checked:null,stale:false});
  const [connection,setConnection]=useState('connecting');
  useEffect(()=>{
    if(!visible)return;
    setConnection('connecting');
    const stream=new EventSource('/api/news-stream');
    stream.onmessage=event=>{setWire(JSON.parse(event.data));setConnection('open');};
    stream.onerror=()=>setConnection('reconnecting');
    return ()=>stream.close();
  },[visible]);
  return {wire,connection};
}

function CoinLogo({url}){
  const [failed,setFailed]=useState(null);
  if(!url || failed===url)return null;
  return <img className="coin-logo" alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
    width={20} height={20} src={url} onError={()=>setFailed(url)} />;
}

function Outside({href,children,className}){
  return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function NewsRow({story,pressed,logos,onSelect}){
  const marks=logoIds(story).filter(id=>logos.has(id)).slice(0,3);
  return (
    <button type="button" className="news-row" aria-pressed={pressed} onClick={onSelect}>
      <small>{marks.map(id=><CoinLogo key={id} url={logos.get(id)} />)}{story.publisher+' · '+storyTime(story.time)}</small>
      <strong>{story.title}</strong>
    </button>
  );
}

function Moves({chart}){
  if(chart.status==='loading')return <section className="story-moves"><p>Measuring the move around publication…</p></section>;
  if(chart.status!=='ready')return <section className="story-moves"><p>The move around publication is unavailable.</p></section>;
  const view=movesView(chart.report);
  return (
    <section className="story-moves">
      <h4>What the market did</h4>
      {!view?<p>There are too few market observations around publication to measure the move.</p>:<>
        <p className={'lead-chip'+(view.early?' early':'')}>{view.chip}</p>
        <dl>{view.rows.map(([label,value,note])=><div key={label} className="move-row">
          <dt>{label}{note && <small>{note}</small>}</dt><dd>{value}</dd>
        </div>)}</dl>
        <small>{view.basis}</small>
      </>}
    </section>
  );
}

function Reaction({reaction}){
  const {sentence,link}=reactionView(reaction);
  return (
    <div className="fact-reaction">
      <strong>Market reaction</strong><p>{sentence}</p>
      {link && <Outside href={link}>Open scheduled volume check</Outside>}
    </div>
  );
}

function HeadlineFacts({facts,reaction,onRetry}){
  if(facts.status!=='ready' && facts.status!=='error')return <section className="headline-facts"><p role="status">Checking headline…</p></section>;
  if(facts.status==='error'){
    return <section className="headline-facts"><p role="status">{facts.message}</p>
      <button type="button" onClick={onRetry}>Retry headline check</button></section>;
  }
  const report=facts.report,{checks,rest}=factsView(report);
  return (
    <section className="headline-facts">
      <h4>Check this headline</h4>
      {checks.map((check,i)=><div key={i}>
        <p><strong>{check.label}</strong>{' · “'+check.clause+'”'}<small>{check.note}</small></p>
        {check.evidence && <details>
          <summary>Samples and match threshold</summary>
          <p>{check.evidence.samples}</p><p>{check.evidence.threshold}</p>
          <Outside href="https://docs.coingecko.com/reference/coins-id-market-chart-range">CoinGecko historical chart documentation</Outside>
          <code>{check.evidence.source}</code>
        </details>}
      </div>)}
      {rest && <p><strong>Can’t check</strong>{' · '+rest}
        <small>This check uses headline text and CoinGecko market data. It cannot establish causes or confirm off-market events.</small></p>}
      <Reaction reaction={reaction ?? report.reaction} />
      {report.about && <details className="fact-about">
        <summary>{'About '+report.about.name}</summary><p>{report.about.excerpt}</p>
        <Outside href={report.about.url}>Profile and description on CoinGecko</Outside>
      </details>}
    </section>
  );
}

function Observations({story,watch}){
  const {lines,claim}=observationView(story,watch);
  return (
    <details className="wire-observations">
      <summary>Market observations</summary>
      <div className="story-observation"><strong>Market observations</strong>{lines.map(line=><p key={line}>{line}</p>)}</div>
      {claim && <><p>{claim.question}</p><a className="check-link" href={claim.link} target="_blank" rel="noopener">Explore trading around this story</a></>}
    </details>
  );
}

function Tape({chart}){
  if(chart.status==='idle')return <p>Trades appear for SOL stories.</p>;
  if(chart.status==='loading')return <p>Loading trades…</p>;
  if(chart.status!=='ready')return null;
  const view=tapeView(chart.report);
  if(!view.rows.length)return <p>{view.note}</p>;
  return <>
    <p>{view.note}</p>
    <div className="table-scroll" tabIndex={0} aria-label="Largest trades around publication">
      <table>
        <thead><tr>{['Time (UTC)','vs story','Trade','Value','Transaction'].map(title=><th key={title}>{title}</th>)}</tr></thead>
        <tbody>{view.rows.map(row=><tr key={row.key}>
          <td>{row.time}</td><td>{row.gap}</td><td className={row.side}>{row.trade}</td><td>{row.value}</td>
          <td><Outside href={row.explorer}>Solana Explorer</Outside></td>
        </tr>)}</tbody>
      </table>
    </div>
    <Outside href={view.pool}>On-chain trades via GeckoTerminal</Outside>
  </>;
}

function StoryCard({story}){
  const [failed,setFailed]=useState(null);
  return (
    <div className="story-card">
      <small>{story.publisher+' · '+storyTime(story.time)}</small>
      <h3>{story.title}</h3>
      {story.image && failed!==story.image && <img className="story-thumb" alt="" loading="lazy" referrerPolicy="no-referrer"
        src={story.image} onError={()=>setFailed(story.image)} />}
      <Outside href={story.url}>{'Read at '+story.publisher}</Outside>
    </div>
  );
}

// The news desk: headlines on the left; the selected story's market, its checks and the largest
// Solana trades fill the rest. Only the latest selection's requests may update the panels.
export function NewsDesk(){
  const visible=useVisible();
  const {wire,connection}=useWire(visible);
  const watchState=usePolled('/api/story-watch',visible,60000,data=>Boolean(data?.checked));
  const coins=usePolled('/api/today?view=coins',visible,60000).data;
  const movers=usePolled('/api/today?view=movers',visible,300000).data;
  const [filter,setFilter]=useState('all');
  const [accepted,setAccepted]=useState(null);
  const [limit,setLimit]=useState(12);
  const [selected,setSelected]=useState(null);
  const [facts,setFacts]=useState({status:'idle'});
  const [chart,setChart]=useState({status:'idle'});
  const [retry,setRetry]=useState(0);
  const listRef=useRef(null),pairRef=useRef(null),chartRef=useRef(null);
  const watch=watchState.data;
  const logos=useMemo(()=>new Map(Object.entries(coins?.logos ?? {})),[coins]);
  const rowsFor=key=>key==='coins'?coins?.rows:key==='movers'?movers?.rows:undefined;
  const stories=useMemo(()=>feedArticles({wire,watch,filter,rows:rowsFor(filter)}),[wire,watch,filter,coins,movers]); // eslint-disable-line react-hooks/exhaustive-deps
  const list=useMemo(()=>accepted?stories.filter(story=>accepted.has(story.url)):[],[stories,accepted]);
  const shown=useMemo(()=>list.slice(0,limit),[list,limit]);
  const held=waiting(accepted,stories);
  const key=storyKey(selected);

  useEffect(()=>{if(matchMedia('(max-width: 40rem)').matches)setLimit(5);},[]);
  useEffect(()=>{
    const host=listRef.current;
    const reading=Boolean(host) && (host.scrollTop>4 || host.contains(document.activeElement));
    setAccepted(prior=>acceptStories(prior,stories,{reading}));
  },[stories]);
  // A revised headline becomes a new selection and is checked again. Everything else about the
  // selected headline (observations, follow-up status) is read from the current feed below.
  useEffect(()=>{
    if(!selected){if(shown.length)setSelected(shown[0]);return;}
    const revised=revisedStory(stories,selected);
    if(revised)setSelected(revised);
  },[stories,shown,selected]);

  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    setFacts({status:'loading',key});
    request('/api/headline-facts?'+storyQuery(selected),controller.signal)
      .then(report=>setFacts({status:'ready',report,key}))
      .catch(error=>{if(!controller.signal.aborted)setFacts({status:'error',message:error.message,key});});
    return ()=>controller.abort();
  },[key,retry]); // eslint-disable-line react-hooks/exhaustive-deps

  // The chart refreshes each minute until its window closes with data; a failed refresh keeps the last chart.
  useEffect(()=>{
    if(!selected)return;
    let cancelled=false,pending=false,settled=false,hasChart=false;
    const controller=new AbortController();
    setChart({status:'loading',key});
    const refresh=async()=>{
      if(cancelled || document.hidden || pending || settled || chartRef.current?.contains(document.activeElement))return;
      pending=true;
      try{
        const report=await request('/api/story-chart?'+storyQuery(selected),controller.signal);
        if(cancelled)return;
        const series=report.candles ?? report.points;
        if(hasChart && !series?.length){setChart(prior=>({...prior,delayed:true}));return;}
        hasChart=Boolean(series?.length);settled=chartSettled(report);
        setChart({status:'ready',report,delayed:false,key});
      }catch(error){
        if(cancelled)return;
        if(hasChart)setChart(prior=>({...prior,delayed:true}));
        else setChart({status:'error',message:error.message,key});
      }finally{pending=false;}
    };
    refresh();
    const timer=setInterval(refresh,60000);
    return ()=>{cancelled=true;controller.abort();clearInterval(timer);};
  },[key]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose=story=>{
    setSelected(story);
    if(matchMedia('(max-width: 62rem)').matches)requestAnimationFrame(()=>pairRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));
  };
  const changeFilter=event=>{
    const next=event.target.value;
    if(listRef.current)listRef.current.scrollTop=0;
    if(selected && !feedArticles({wire,watch,filter:next,rows:rowsFor(next)}).some(story=>story.url===selected.url))setSelected(null);
    setAccepted(null);setFilter(next);
  };
  const showNew=()=>{
    if(listRef.current)listRef.current.scrollTop=0;
    setAccepted(acceptStories(accepted,stories,{force:true}));
    requestAnimationFrame(()=>listRef.current?.querySelector('.news-row')?.focus());
  };
  const live=liveStory(stories,selected);
  const partial=wire.stale || (watchState.failed && filter!=='all');
  const current=!selected?{status:'idle'}:chart.key===key?chart:{status:'loading'};
  const factsNow=facts.key===key?facts:{status:'loading'};
  const report=current.status==='ready'?current.report:null;
  const pairMarks=report?pairLogoIds(report).filter(id=>logos.has(id)):[];

  return (
    <section id="desk" className="terminal" aria-labelledby="desk-title">
      <div className="term-bar">
        <h1 id="desk-title">Solana market stories</h1>
        <p>Pick a headline to see the market around it, what the data supports and the largest trades on Solana.</p>
      </div>
      <section id="news-view" className="term-news" aria-labelledby="news-heading">
        <div className="wire-top">
          <h2 id="news-heading">Live Solana ecosystem news</h2>
          <label>Market <select id="news-category" value={filter} onChange={changeFilter}>
            <option value="all">All coverage</option>
            {marketFilters.map(([value,title])=><option key={value} value={value}>{title}</option>)}
          </select></label>
        </div>
        <p id="wire-status" role="status">{wireStatus({wire,connection,partial})}</p>
        <button id="wire-new" type="button" hidden={!held} onClick={showNew}>{held?'Show '+held+' new '+(held===1?'story':'stories'):''}</button>
        <div id="news-body" aria-label="Headlines" ref={listRef}>
          {shown.map(story=><NewsRow key={story.url} story={story} logos={logos} pressed={story.url===selected?.url} onSelect={()=>choose(story)} />)}
          {!shown.length && <p className="wire-empty">{wire.checked?'No recent headlines for this market.':
            partial || connection==='reconnecting'?'Headlines temporarily unavailable.':'Checking stories…'}</p>}
        </div>
        <button id="wire-more" type="button" hidden={list.length<=limit}
          onClick={()=>{setLimit(count=>count+10);setAccepted(acceptStories(accepted,stories,{force:true}));}}>Show older stories</button>
      </section>
      <div className="term-main">
        <section className="term-chart" aria-labelledby="story-pair">
          <div className="story-head">
            <h2 id="story-pair" ref={pairRef}>
              {report?<>{pairMarks.length>0 && <span className="pair-logos">{pairMarks.map(id=><CoinLogo key={id} url={logos.get(id)} />)}</span>}{report.market.label}</>:
                'Market around the story'}
            </h2>
            <small id="story-source">{report?sourceLine(report,current.delayed):current.status==='loading'?'Loading…':''}</small>
          </div>
          <div id="story-chart" aria-live="polite" ref={chartRef}>
            {current.status==='idle' && <p>Select a headline to see its market.</p>}
            {current.status==='loading' && <p>Loading the market around publication…</p>}
            {current.status==='error' && <p>{current.message}</p>}
            {report && <StoryChart key={key} report={report} />}
          </div>
        </section>
        <section className="term-tape" aria-labelledby="tape-title">
          <h2 id="tape-title">Evidence tape · largest Solana trades</h2>
          <div id="story-tape"><Tape chart={current} /></div>
        </section>
      </div>
      <aside className="term-facts" aria-label="Selected story">
        <div id="story-facts">
          {!selected?<p>Select a headline to check it.</p>:<>
            <StoryCard story={live} />
            <Moves chart={current} />
            <HeadlineFacts facts={factsNow} reaction={live.claim} onRetry={()=>setRetry(count=>count+1)} />
            {live.direct && <Observations story={live} watch={watch} />}
          </>}
        </div>
      </aside>
    </section>
  );
}
