import {isCoinId} from './coverage.mjs';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const hour = 3600;
export const hours = 6;

export function isBase58Bytes(value, bytes) {
  if (typeof value !== 'string' || value.length < bytes || value.length > Math.ceil(bytes*8/Math.log2(58))) return false;
  let number = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return false;
    number = number * 58n + BigInt(digit);
  }
  const leadingZeros = value.match(/^1*/)[0].length;
  const byteCount = number === 0n ? 0 : Math.ceil(number.toString(2).length / 8);
  return leadingZeros + byteCount === bytes;
}

export function isAddress(value) {
  return isBase58Bytes(value,32);
}

function positive(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value))) return false;
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

export function selectPools(response, mint) {
  if (!isAddress(mint) || !Array.isArray(response?.data)) throw Error('Invalid mint or pool response.');
  const selected = new Map();
  for (const item of response.data) {
    const attrs = item?.attributes, rel = item?.relationships;
    const address = attrs?.address;
    if (item?.type !== 'pool' || !isAddress(address) || item.id !== 'solana_' + address ||
        !positive(attrs.reserve_in_usd)) continue;
    const target = 'solana_' + mint;
    const base = rel?.base_token?.data?.id === target, quote = rel?.quote_token?.data?.id === target;
    if (base === quote || selected.has(address)) continue;
    selected.set(address, { address, side:base ? 'base' : 'quote', name:attrs.name || address,
      venue:rel?.dex?.data?.id || 'Unspecified', reserve:Number(attrs.reserve_in_usd) });
  }
  return [...selected.values()].sort((a,b)=>b.reserve-a.reserve || a.address.localeCompare(b.address)).slice(0,2);
}

export function windowClose(now) {
  return Math.floor(now / 1000 / hour) * hour;
}

export function measure(response, mint, side, end) {
  // CoinGecko names the requested token as meta.base, whether it is the pool's base or quote token.
  if (response?.meta?.base?.address !== mint) return {reason:'Chart token did not match the requested mint.'};
  const rows = response?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(rows)) return {reason:'No candle series available.'};
  const start = end - hours*hour, candles = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row[0] < start || row[0] >= end) continue;
    const [time,open,high,low,close,volume] = row;
    if (!Number.isInteger(time) || time % hour !== 0 || candles.has(time) ||
        ![open,high,low,close,volume].every(n=>typeof n === 'number' && positive(n)) ||
        low > Math.min(open,close) || high < Math.max(open,close)) return {reason:'Invalid, repeated or inactive candle.'};
    candles.set(time,{time,open,close,volume});
  }
  if (candles.size !== hours) return {reason:'Incomplete six-hour trading history.'};
  const evidence = [...candles.values()].sort((a,b)=>a.time-b.time);
  const move = (evidence.at(-1).close/evidence[0].open-1)*100;
  if (!Number.isFinite(move)) return {reason:'Price change is outside supported numeric range.'};
  return {move,evidence};
}

export async function snapshot({mint, now, read, mode}) {
  if (!isAddress(mint)) throw Error('Enter a Base58 address that decodes to 32 bytes.');
  const end = windowClose(now);
  const path = '/onchain/networks/solana/tokens/'+mint+'/pools?page=1';
  const selected = selectPools(await read(path),mint);
  const pools = [];
  for (const pool of selected) {
    const chart = '/onchain/networks/solana/pools/'+pool.address+'/ohlcv/hour?currency=usd&token='+pool.side+
      '&before_timestamp='+(end-1)+'&limit='+hours+'&include_empty_intervals=false';
    const result = measure(await read(chart),mint,pool.side,end);
    pools.push({...pool,chart,...result});
  }
  const gap = pools.length === 2 && pools.every(p=>p.evidence) ? Math.abs(pools[0].move-pools[1].move) : null;
  return {mode,mint,asOf:new Date(now).toISOString(),start:end-hours*hour,end,path,pools,gap};
}

export function provider(key, fetcher=fetch) {
  if (!key?.trim()) throw Error('Live mode needs COINGECKO_API_KEY in the local .env file.');
  return async path => {
    const categories = path.startsWith('/coins/markets?') ?
      new URLSearchParams(path.slice('/coins/markets?'.length)).getAll('category') : [];
    const solanaMarkets = categories.length===1 && categories[0]==='solana-ecosystem';
    const newsIds = path.startsWith('/news?') ? new URLSearchParams(path.slice('/news?'.length)).getAll('coin_id') : [];
    const scopedNews = newsIds.length===1 && isCoinId(newsIds[0]);
    const coinChart = /^\/coins\/[a-z0-9-]+\/market_chart(?:\/range)?\?/.test(path);
    const coinProfile = /^\/coins\/[a-z0-9-]+\?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false$/.test(path);
    if (!path.startsWith('/onchain/networks/solana/') && !path.startsWith('/simple/price?') && !solanaMarkets &&
        !scopedNews && !coinChart && !coinProfile) throw Error('Unsupported provider path.');
    let res;
    try {
      res = await fetcher('https://pro-api.coingecko.com/api/v3'+path,{
        headers:{'x-cg-pro-api-key':key},redirect:'error',signal:AbortSignal.timeout(12000)
      });
    } catch { throw Error('CoinGecko request failed or timed out.'); }
    if (!res.ok) throw Error('CoinGecko returned HTTP '+res.status+'. No live report was generated.');
    try { return await res.json(); } catch { throw Error('CoinGecko returned unreadable data.'); }
  };
}
