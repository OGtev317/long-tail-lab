import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {provider} from './market.mjs';
import {answer, pulse} from './desk.mjs';

const port = Number(process.env.PORT || 4367);
const origin = 'http://127.0.0.1:'+port;
const read = provider(process.env.COINGECKO_API_KEY);
const assets = new Map([['/',['index.html','text/html']],['/desk.js',['desk.js','text/javascript']],['/desk.css',['desk.css','text/css']]]);
let feed;
function today() {
  if (feed && Date.now() < feed.expires) return feed.promise;
  const entry = {expires: Date.now()+60_000};
  entry.promise = pulse(read).then(data => ({...data, retrieved:new Date().toISOString()})).catch(error => {
    if (feed===entry) feed=undefined;
    throw error;
  });
  feed=entry;
  return entry.promise;
}

createServer(async (req,res) => {
  const send = (code,type,body) => {
    res.writeHead(code, {'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    res.end(body);
  };
  try {
    if (req.headers.host !== '127.0.0.1:'+port || req.method !== 'GET') return send(403,'text/plain','Local requests only.');
    const url = new URL(req.url,origin);
    const asset = assets.get(url.pathname);
    if (asset) return send(200,asset[1],await readFile(new URL('../web/'+asset[0],import.meta.url)));
    if (req.headers['x-pool-brief'] !== 'desk' || (req.headers.origin && req.headers.origin !== origin))
      return send(403,'text/plain','Open the local dashboard.');
    if (url.pathname === '/api/today') return send(200,'application/json',JSON.stringify(await today()));
    if (url.pathname !== '/api/ask') return send(404,'text/plain','Unknown route.');
    const result = await answer(url.searchParams.get('q'),read);
    send(200,'application/json',JSON.stringify({...result, retrieved:result.sources.length ? new Date().toISOString() : null}));
  } catch (error) {
    const detail = error.message.startsWith('CoinGecko ') ? error.message : 'The request could not be completed.';
    send(502,'application/json',JSON.stringify({error:detail}));
  }
}).listen(port,'127.0.0.1',()=>console.log('Pool Brief is available at '+origin));
