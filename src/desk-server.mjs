import {createServer} from 'node:http';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {createTradeDesk,finalizedTransaction} from './hour-trades.mjs';
import {createClaimDesk} from './claim-desk.mjs';
import {claimId} from './claim-check.mjs';
import {createWatcher} from './story-watch.mjs';
import {provider} from './market.mjs';
import {createNewsWire} from './news-wire.mjs';
import {createHeadlineFacts,eligibleHeadlineAssets,selectHeadline} from './headline-facts.mjs';
import {createStoryCharts} from './story-chart.mjs';
import {isCoinId,marketNews,solanaAsset} from './coverage.mjs';
import {answer,scopeMessage} from './desk.mjs';
import {priceHistory} from './price-history.mjs';
import {assetInCatalog,listedAssets,marketView} from './markets-feed.mjs';

const port = Number(process.env.PORT || 4367);
const origin = 'http://127.0.0.1:'+port;
const read = provider(process.env.COINGECKO_API_KEY);
const assets = new Map([['/',['index.html','text/html']],['/claim',['claim.html','text/html']],['/claim.js',['claim.js','text/javascript']],['/hour.js',['hour.js','text/javascript']],['/hour',['hour.html','text/html']],['/pulse.js',['pulse.js','text/javascript']],['/pulse-data.js',['pulse-data.js','text/javascript']],['/desk.js',['desk.js','text/javascript']],['/charts.js',['charts.js','text/javascript']],['/coverage.js',['coverage.js','text/javascript']],['/desk.css',['desk.css','text/css']],['/follow.css',['follow.css','text/css']],['/follow.js',['follow.js','text/javascript']]]);
assets.set('/market-brief.js',['market-brief.js','text/javascript']);
assets.set('/headline-facts.js',['headline-facts.js','text/javascript']);
assets.set('/story-terminal.js',['story-terminal.js','text/javascript']);
const feeds = new Map();

function today(view) {
  const feed=feeds.get(view);
  if (feed && Date.now() < feed.expires) return feed.promise;
  const entry = {expires:Date.now()+60_000};
  entry.promise=marketView(view,read).then(data=>({...data,retrieved:new Date().toISOString()})).catch(error=>{
    if (feeds.get(view)===entry) feeds.delete(view);
    throw error;
  });
  feeds.set(view,entry);
  return entry.promise;
}

const loadAssets=()=>listedAssets(today);
async function assetFor(coin,options){
  if(!isCoinId(coin))return null;
  if(coin===solanaAsset.id)return solanaAsset;
  return assetInCatalog(await loadAssets(),coin,options);
}
const newsWire=createNewsWire({read,loadAssets});

const stateDir=new URL('../out/',import.meta.url);
const headlineFacts=createHeadlineFacts({directory:new URL('headline-facts/',stateDir).pathname,read});
const storyCharts=createStoryCharts({read});
const claims=await createClaimDesk({directory:new URL('claim-history-v2/',stateDir).pathname,read});
const trades=createTradeDesk({directory:new URL('trade-hours/',stateDir).pathname,claims,read});
const stateFile=new URL('story-watch-v1.json',stateDir);
let initial;
try{initial=JSON.parse(await readFile(stateFile,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
if(initial && Object.values(initial.cards).some(card=>card.stories.some(story=>!story.direct)))initial=undefined;
if(initial){initial.discovered=0;initial.checked=0;}
const watcher=createWatcher({feed:today,read,loadAssets,initial,save:async snapshot=>{
  await mkdir(stateDir,{recursive:true});
  const temp=new URL('story-watch-'+process.pid+'.tmp',stateDir);
  await writeFile(temp,JSON.stringify(snapshot));
  await rename(temp,stateFile);
}});
function tick(){watcher.tick().then(snapshot=>claims.tick(Object.values(snapshot.cards).flatMap(card=>card.stories))).catch(()=>console.error('Story tracker could not complete its local update.'));}
const chatViews=new Map([['top coins','coins'],['biggest moves','movers'],["what’s moving",'movers'],["what's moving",'movers'],['what is moving','movers'],['solana pools','pools'],['trending solana pools','pools']]);

createServer(async (req,res) => {
  const send = (code,type,body) => {
    res.writeHead(code, {'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; img-src 'self' https://assets.coingecko.com https://coin-images.coingecko.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    res.end(body);
  };
  try {
    if (req.headers.host !== '127.0.0.1:'+port || req.method !== 'GET') return send(403,'text/plain','Local requests only.');
    const url = new URL(req.url,origin);
    const asset = assets.get(url.pathname);
    if (asset) return send(200,asset[1],await readFile(new URL('../web/'+asset[0],import.meta.url)));
    if (url.pathname === '/api/news-stream') {
      const sameSite=req.headers['sec-fetch-site']==='same-origin' || req.headers['x-pool-brief']==='desk';
      if(!sameSite || (req.headers.origin && req.headers.origin!==origin))return send(403,'text/plain','Open the local dashboard.');
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
      res.write('retry: 5000\n\n');
      const stop=newsWire.subscribe(state=>res.write('data: '+JSON.stringify(state)+'\n\n'));
      const keepalive=setInterval(()=>res.write(': heartbeat\n\n'),15000);
      res.on('close',()=>{clearInterval(keepalive);stop();});return;
    }
    if (req.headers['x-pool-brief'] !== 'desk' || (req.headers.origin && req.headers.origin !== origin))
      return send(403,'text/plain','Open the local dashboard.');
    if (url.pathname === '/api/today') return send(200,'application/json',JSON.stringify(await today(url.searchParams.get('view') ?? 'pools')));
    if (url.pathname === '/api/story-watch') {
      const snapshot=watcher.snapshot();
      const current=snapshot.checked?snapshot:await watcher.tick();
      const cards=Object.fromEntries(Object.entries(current.cards).map(([key,card])=>[key,{
        ...card,stories:card.stories.map(story=>({...story,claim:claims.summary(claimId(story))}))
      }]));
      return send(200,'application/json',JSON.stringify({...current,cards,followed:claims.followed(),finding:claims.latestFinding(),promises:claims.promises()}));
    }
    if (url.pathname === '/api/story-chart') {
      // The same admission as the headline check: an exact recent headline and its tagged, named Solana assets.
      const tracked=Object.values(watcher.snapshot().cards).flatMap(card=>card.stories);
      const story=selectHeadline(url.searchParams,newsWire.snapshot().stories,tracked);
      if(!story)return send(404,'application/json',JSON.stringify({error:'This headline changed or is outside recent coverage.'}));
      const catalog=story.tags.some(id=>id!==solanaAsset.id)?await loadAssets():[];
      const eligible=eligibleHeadlineAssets(story,catalog);
      if(!eligible.length)return send(503,'application/json',JSON.stringify({error:'The headline’s market is unavailable. Try again later.'}));
      return send(200,'application/json',JSON.stringify(await storyCharts(story,eligible)));
    }
    if (url.pathname === '/api/headline-facts') {
      const tracked=Object.values(watcher.snapshot().cards).flatMap(card=>card.stories);
      const story=selectHeadline(url.searchParams,newsWire.snapshot().stories,tracked);
      if(!story)return send(404,'application/json',JSON.stringify({error:'This headline changed or is outside recent coverage.'}));
      const catalog=story.tags.some(id=>id!==solanaAsset.id)?await loadAssets():[];
      const eligible=eligibleHeadlineAssets(story,catalog);
      if(!eligible.length)return send(503,'application/json',JSON.stringify({error:'The headline’s market is unavailable. Try again later.'}));
      const facts=await headlineFacts(story,eligible);
      const reactions=eligible.map(({id})=>claims.summary(claimId({...story,coin:id,direct:true}))).filter(Boolean);
      const reaction=reactions.find(item=>['rose','fell','flat'].includes(item.status))??reactions[0]??null;
      return send(200,'application/json',JSON.stringify({...facts,reaction}));
    }
    if (url.pathname === '/api/hour-trades') {
      return send(200,'application/json',JSON.stringify(await trades.inspect(url.searchParams)));
    }
    if (url.pathname === '/api/hour-tx') {
      const selection=await trades.transaction(url.searchParams);
      return send(200,'application/json',JSON.stringify(await finalizedTransaction(selection)));
    }
    if (url.pathname === '/api/claim') {
      const id=url.searchParams.get('id');
      const version=url.searchParams.get('v');
      const record=claims.lookup(id,version);
      if(record) return send(200,'application/json',JSON.stringify(record));
      const summary=claims.summary(id);
      if(version===null && summary?.status==='queued') return send(202,'application/json',JSON.stringify({queued:true,plan:summary.plan,closed:summary.next===null}));
      return send(404,'application/json',JSON.stringify({error:'No saved edition at this address.'}));
    }
    if (url.pathname === '/api/coverage' || url.pathname === '/api/history') {
      const asset=await assetFor(url.searchParams.get('coin'));
      if(!asset) throw RangeError(scopeMessage);
      const data=url.pathname==='/api/coverage' ? await marketNews(asset,read) :
        await priceHistory(asset.id,url.searchParams.get('days'),read);
      return send(200,'application/json',JSON.stringify(data));
    }
    if (url.pathname !== '/api/ask') return send(404,'text/plain','Unknown route.');
    const question=url.searchParams.get('q') || '';
    const view=chatViews.get(question.trim().toLowerCase().replace(/[?!.]+$/,'').replace(/^(?:show me|show) (?:the )?/,''));
    if (view) return send(200,'application/json',JSON.stringify(await today(view)));
    const result = await answer(question,read,Date.now(),url.searchParams.get('coin'),assetFor);
    send(200,'application/json',JSON.stringify({...result, retrieved:result.sources.length ? new Date().toISOString() : null}));
  } catch (error) {
    if (error instanceof RangeError) return send(400,'application/json',JSON.stringify({error:error.message}));
    const detail = error.message.startsWith('CoinGecko ') ? error.message : 'The request could not be completed.';
    send(502,'application/json',JSON.stringify({error:detail}));
  }
}).listen(port,'127.0.0.1',()=>{
  console.log('SnarkBytes · Solana Market Desk is available at '+origin);
  tick();setInterval(tick,60_000).unref();
  setInterval(()=>newsWire.check(),5000).unref();
});
