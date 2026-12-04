import {pulse} from './desk.mjs';
import {isCoinId} from './coverage.mjs';

export function assetInCatalog(catalog,id,{allowTicker=false}={}){
  if(!catalog) throw RangeError('The Solana ecosystem list is unavailable. Try SOL or check again shortly.');
  const exact=catalog.find(asset=>asset.id===id);
  if(exact || !allowTicker)return exact ?? null;
  const matches=catalog.filter(asset=>asset.symbol.toLowerCase()===id);
  if(matches.length>1)throw RangeError('That ticker matches multiple Solana ecosystem assets. Enter the CoinGecko ID.');
  return matches[0] ?? null;
}

// Coin logos stay links to CoinGecko's image host, never copies. The small variant is enough for an icon,
// and anything that is not a CoinGecko coin image is dropped.
const logoHosts = new Set(['coin-images.coingecko.com','assets.coingecko.com']);
export function logoUrl(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !logoHosts.has(url.hostname) || url.port || url.username || url.password ||
      !/^\/coins\/images\/\d+\/(?:thumb|small|large)\/[^/]+$/.test(url.pathname)) return null;
  url.pathname = url.pathname.replace(/\/(?:thumb|large)\//, '/small/');
  return url.href;
}

const groups = new Map([
  ['coins', ['Solana ecosystem', 'solana-ecosystem']],
  ['movers', ['Biggest ecosystem moves', 'solana-ecosystem']]
]);

// The assets that scope every coin request, or null when CoinGecko cannot supply the list. An
// empty list would mean that every saved asset left the category, so a failure must not look like one.
export async function listedAssets(view) {
  try { return (await view('coins')).assets; } catch { return null; }
}

export async function marketView(view, read) {
  if (view === 'pools') return pulse(read);
  if (!groups.has(view)) throw RangeError('Unknown market view.');
  const [title, category] = groups.get(view);
  const movers = view === 'movers';
  const query = new URLSearchParams({vs_currency:'usd',order:'market_cap_desc',per_page:'100',page:'1'});
  if (category) query.set('category',category);
  const path = '/coins/markets?'+query;
  const data = await read(path);
  if (!Array.isArray(data)) throw Error('CoinGecko returned an unreadable market list.');
  const number = (n, signed=false) => Number.isFinite(n) && (signed || n>=0) ? n : null;
  let rows = data.slice(0,100).filter(r => isCoinId(r?.id) && typeof r.name==='string').map(r => ({
    id:r.id, name:r.name, symbol:String(r.symbol ?? '').toUpperCase(), image:logoUrl(r.image), price:number(r.current_price),
    change:number(r.price_change_percentage_24h,true), volume:number(r.total_volume), cap:number(r.market_cap)
  }));
  const assets = rows.map(({id,name,symbol})=>({id,name,symbol}));
  // Logos travel beside the asset list, not in it: the list scopes requests and names saved reports.
  const logos = Object.fromEntries(rows.filter(row=>row.image).map(row=>[row.id,row.image]));
  if (movers) rows=rows.filter(r=>r.change!==null).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change));
  return {title, rows:rows.slice(0,8), assets, logos, detail:movers
    ? 'Largest absolute 24-hour price changes among the top 100 Solana ecosystem coins by market cap.'
    : 'CoinGecko Solana ecosystem category, ranked by market cap. USD prices, change and volume are global aggregates across markets. Change and volume cover the last 24 hours.', sources:[path]};
}
