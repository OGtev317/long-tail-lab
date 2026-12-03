import {createHash} from 'node:crypto';
import {selectPools} from './market.mjs';

const hour = 3600;
const duration = 3 * hour;
const legacy = 'solana-pool-volume-v1';
export const formula = 'sol-usdc-volume-v2';
const assets = new Map([
  ['solana', {name:'Wrapped SOL', mint:'So11111111111111111111111111111111111111112'}],
  ['usd-coin', {name:'USDC', mint:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}]
]);

export function claimId(story) {
  if (!story.direct || !assets.has(story.coin)) return null;
  return createHash('sha256').update(JSON.stringify([story.coin,story.url,story.time,story.title])).digest('hex');
}

export function windows(time) {
  const beforeEnd = Math.floor(time / (hour * 1000)) * hour;
  const afterStart = Math.ceil(time / (hour * 1000)) * hour;
  return {beforeStart:beforeEnd-duration, beforeEnd, afterStart, afterEnd:afterStart+duration};
}

function volume(rows, start) {
  const values = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || !Number.isSafeInteger(row[0])) return null;
    const [time,,,,,usd] = row;
    if (time < start || time >= start+duration) continue;
    if (time % hour || values.has(time) || !Number.isFinite(usd) || usd < 0) return null;
    values.set(time, usd);
  }
  const total = [...values.values()].reduce((sum, value) => sum+value, 0);
  return values.size === duration/hour && Number.isFinite(total) ? total : null;
}

const discoveryPath = mint => '/onchain/networks/solana/tokens/'+mint+'/pools?page=1';
const sol = assets.get('solana').mint;
const usdc = assets.get('usd-coin').mint;
function selectPair(response) {
  const rows = response?.data;
  if (!Array.isArray(rows)) throw Error('Missing pool selection evidence.');
  return selectPools({data:rows.filter(item => {
    const relations = item?.relationships;
    const mints = [relations?.base_token?.data?.id,relations?.quote_token?.data?.id];
    return mints.includes('solana_'+sol) && mints.includes('solana_'+usdc);
  })},sol);
}
function candlePath(pool, window) {
  const count = (window.afterEnd-window.beforeStart)/hour;
  return '/onchain/networks/solana/pools/'+pool.address+'/ohlcv/hour?currency=usd&token='+pool.side+
    '&before_timestamp='+(window.afterEnd-1)+'&limit='+count+'&include_empty_intervals=true';
}

// Both the live response and offline replay use the same versioned arithmetic and selection rules.
export function replay(inputs) {
  const {story, discovery, charts, startedAt} = inputs;
  const asset = assets.get(story.coin);
  const old = inputs.formula === legacy;
  if ((!old && inputs.formula !== formula) || !asset || !Number.isSafeInteger(story.time) ||
      !Number.isSafeInteger(startedAt)) throw Error('Unsupported claim evidence.');
  const window = windows(story.time);
  const base = {asset, window, pools:[]};
  if (startedAt < window.afterEnd*1000) return {...base,status:'pending'};
  if (!old && discovery?.error) return {...base,status:'insufficient',reason:'Pool selection unavailable from CoinGecko.'};
  if (discovery?.path !== discoveryPath(old ? asset.mint : sol) || !Array.isArray(discovery.data?.data)) throw Error('Missing pool selection evidence.');
  const selected = old ? selectPools(discovery.data, asset.mint) : selectPair(discovery.data);
  const pools = selected.map(pool => {
    const chart = charts.find(c => c.path === candlePath(pool, window));
    const rows = chart?.data?.data?.attributes?.ohlcv_list;
    const meta = chart?.data?.meta;
    const chartMints = [meta?.base?.address,meta?.quote?.address];
    const matches = old ? meta?.[pool.side]?.address === asset.mint :
      chartMints.includes(sol) && chartMints.includes(usdc);
    if (!matches || !Array.isArray(rows)) return {...pool,reason:'Missing series or mint mismatch.'};
    const before = volume(rows,window.beforeStart), after = volume(rows,window.afterStart);
    if (before === null || after === null) return {...pool,reason:'Missing, repeated or invalid hourly observation.'};
    const measured = {...pool,before,after,change:after-before};
    if (!old) measured.hourly = rows.filter(([t]) =>
      (t>=window.beforeStart && t<window.beforeEnd) || (t>=window.afterStart && t<window.afterEnd)
    ).map(([t,,,,,v])=>[t,v]).sort(([a],[b])=>a-b);
    return measured;
  });
  const result = {...base,pools,status:'insufficient'};
  if (pools.length !== 2 || pools.some(p=>p.reason)) return result;
  const before = pools[0].before+pools[1].before, after = pools[0].after+pools[1].after;
  const gains = pools.reduce((sum,p)=>sum+Math.max(0,p.change),0);
  if (![before,after,gains].every(Number.isFinite)) return result;
  return {...result,status:after>before?'rose':after<before?'fell':'flat',before,after,
    pools:pools.map(p=>({...p, shareOfGains:gains ? Math.max(0,p.change)/gains : null}))};
}

export async function checkClaim(story, read, clock=Date.now, lockedDiscovery) {
  if (!claimId(story)) throw new RangeError('Unsupported story.');
  const {coin,title,url,time,publisher} = story;
  const inputs = {formula,story:{coin,title,url,time,publisher},startedAt:clock(),charts:[]};
  const window = windows(time);
  const capture = async path => ({path,data:await read(path),retrievedAt:clock()});
  if (inputs.startedAt >= window.afterEnd*1000) {
    const path = discoveryPath(sol);
    try {
      inputs.discovery = lockedDiscovery || await capture(path);
      if (!Array.isArray(inputs.discovery.data?.data)) throw Error('Invalid discovery response.');
    } catch {
      inputs.discovery = {path,error:'Pool selection unavailable from CoinGecko.',retrievedAt:clock()};
      return {inputs,result:replay(inputs)};
    }
    const pools = selectPair(inputs.discovery.data);
    inputs.charts = await Promise.all(pools.map(async pool => {
      const path = candlePath(pool,window);
      try { return await capture(path); }
      catch { return {path,error:'CoinGecko candles unavailable.',retrievedAt:clock()}; }
    }));
  }
  return {inputs,result:replay(inputs)};
}
