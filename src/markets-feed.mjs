import {pulse} from './desk.mjs';

const groups = new Map([
  ['coins', ['Top coins', '']],
  ['movers', ['Biggest moves', '']],
  ['stablecoins', ['Stablecoins', 'stablecoins']],
  ['defi', ['DeFi', 'decentralized-finance-defi']],
  ['assets', ['Tokenized assets', 'tokenized-products']]
]);

export async function marketView(view, read) {
  if (view === 'pools') return pulse(read);
  if (!groups.has(view)) throw RangeError('Unknown market view.');
  const [title, category] = groups.get(view);
  const movers = view === 'movers';
  const query = new URLSearchParams({vs_currency:'usd',order:'market_cap_desc',per_page:movers?'100':'8',page:'1'});
  if (category) query.set('category',category);
  const path = '/coins/markets?'+query;
  const data = await read(path);
  if (!Array.isArray(data)) throw Error('CoinGecko returned an unreadable market list.');
  const number = (n, signed=false) => Number.isFinite(n) && (signed || n>=0) ? n : null;
  let rows = data.filter(r => typeof r?.id==='string' && typeof r.name==='string').map(r => ({
    id:r.id, name:r.name, symbol:String(r.symbol ?? '').toUpperCase(), price:number(r.current_price),
    change:number(r.price_change_percentage_24h,true), volume:number(r.total_volume), cap:number(r.market_cap)
  }));
  if (movers) rows=rows.filter(r=>r.change!==null).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change));
  return {title, rows:rows.slice(0,8), detail:movers
    ? 'Largest absolute 24-hour price changes among the top 100 coins by market cap.'
    : 'Ranked by market cap. Prices in USD. Change and volume cover the last 24 hours.', sources:[path]};
}
