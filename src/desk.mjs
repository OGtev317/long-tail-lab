import {isCoinId,marketNews,solanaAsset} from './coverage.mjs';
import {isAddress, windowClose} from './market.mjs';

export const trendPath = '/onchain/networks/solana/trending_pools?duration=24h&page=1';
const aliases = new Map(Object.entries({sol:'solana', usdc:'usd-coin'}));
const usd = n => n.toLocaleString('en-US', {style:'currency', currency:'USD', maximumSignificantDigits:8});
const guide = 'Try “What is the price of SOL?”, “24h volume of SOL”, “Trending Solana pools”, or “Busiest hour for pool <Solana pool address>”. For other listed Solana assets, enter the ticker or CoinGecko ID.';
export const scopeMessage = 'Choose SOL or an asset listed in the Solana ecosystem market desk.';

function missing(message) { return {title:message, sources:[]}; }

export async function pulse(read) {
  const response = await read(trendPath);
  if (!Array.isArray(response?.data)) throw Error('CoinGecko returned an unreadable pool list.');
  const pools = [];
  for (const row of response.data) {
    const a = row?.attributes;
    if (row?.type !== 'pool' || !isAddress(a?.address) || row.id !== 'solana_'+a.address) continue;
    if (pools.some(p => p.address === a.address)) continue;
    const raw = a.volume_usd?.h24;
    const valid = (typeof raw === 'number' || typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw)) &&
      Number.isFinite(Number(raw)) && Number(raw) >= 0;
    pools.push({address:a.address, name:a.name || a.address, venue:row.relationships?.dex?.data?.id || '', volume:valid ? Number(raw) : null});
    if (pools.length === 6) break;
  }
  return {title:'Trending Solana pools', detail:'CoinGecko trending order. Volumes cover the trailing 24 hours.', pools, sources:[trendPath]};
}

export function dailyVolume(rows, start, end) {
  if (!Array.isArray(rows)) return null;
  const observed = new Map();
  for (const row of rows) {
    if (!Array.isArray(row)) return null;
    const [t,,,,,volume] = row;
    if (!Number.isInteger(t)) return null;
    if (t < start || t >= end) continue;
    if (t % 3600 || observed.has(t) || !Number.isFinite(volume) || volume < 0) return null;
    observed.set(t, volume);
  }
  if (!observed.size || observed.size !== (end-start)/3600) return null;
  const hours = [...observed].sort(([a],[b]) => a-b);
  const total = hours.reduce((sum,[,volume]) => sum+volume,0);
  if (!Number.isFinite(total) || !total) return null;
  const peak = Math.max(...observed.values());
  return {hours,total,peak,peaks:hours.filter(([,v]) => v === peak).map(([t]) => t), share:peak/total*100};
}

export async function answer(question, read, now = Date.now(), previousCoin = null, assetFor = coin => coin==='solana' ? solanaAsset : null) {
  if (typeof question !== 'string' || question.length > 220) return missing(guide);
  const q = question.trim().replace(/[?.!]+$/, '').trim();
  if (/^(?:(?:show me|show|what are) (?:the )?)?trending (?:pools on solana|solana pools)(?: today)?$/i.test(q)) return pulse(read);
  const pool = q.match(/^(?:(?:what was the|show me the) )?busiest hour (?:today )?for pool ([1-9A-HJ-NP-Za-km-z]{32,44})(?: (last 24 hours))?$/i);
  if (pool && isAddress(pool[1])) {
    const end = windowClose(now), start = pool[2] ? end - 86400 : end - end % 86400;
    const period = pool[2] ? 'in the last 24 completed hours' : 'so far today';
    if (start === end) return missing('The first UTC hour of today is still in progress. Check after 01:00 UTC or add “last 24 hours” to your question.');
    const path = '/onchain/networks/solana/pools/'+pool[1]+'/ohlcv/hour?currency=usd&token=base&include_empty_intervals=true&before_timestamp='+(end-1)+'&limit='+((end-start)/3600);
    const data = await read(path);
    const stats = dailyVolume(data?.data?.attributes?.ohlcv_list,start,end);
    const detail = 'Solana pool '+pool[1]+' · '+new Date(start*1000).toISOString()+' to '+new Date(end*1000).toISOString()+' (completed hours).';
    if (!stats) return {title:'Insufficient coverage or zero total volume for this window.',detail,sources:[path]};
    const times = stats.peaks.map(t => new Date(t*1000).toISOString().slice(11,16)).join(', ');
    return {title:times+' UTC accounted for '+stats.share.toFixed(1)+'%'+(stats.peaks.length>1?' each':'')+' of this pool’s volume '+period+'.',
      detail:detail+' '+usd(stats.peak)+' in each peak hour out of '+usd(stats.total)+'.',hours:stats.hours,sources:[path]};
  }
  let text = q.toLowerCase().replace(/^(?:what is|what's|show me|give me) (?:the )?/, '').replace(/\s+(?:right now|now)$/, '');
  const followup=text.match(/^(?:(?:what about|and) )?(?:its |the )?(news|price|volume|24h volume|change|24h change)$/);
  const hasContext=Boolean(followup && isCoinId(previousCoin));
  if (hasContext) {
    const kind=followup[1].replace(/^(volume|change)$/,'24h $1');
    text=kind+' of '+previousCoin;
  }
  const metric = '(news|price|24h volume|24h change)';
  const id = '([a-z0-9][a-z0-9-]{0,90})';
  const forward = text.match(new RegExp('^'+metric+' (?:of |for )?'+id+'$'));
  const reverse = text.match(new RegExp('^'+id+' '+metric+'$'));
  if (!forward && !reverse) return missing(guide);
  const kind = forward ? forward[1] : reverse[2];
  const name = forward ? forward[2] : reverse[1];
  const asset = await assetFor(aliases.get(name) || name,{allowTicker:!hasContext});
  if(!asset) return missing(scopeMessage);
  if(kind==='news')return marketNews(asset,read,now);
  const coin=asset.id;
  const path = '/simple/price?ids='+coin+'&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true&include_last_updated_at=true';
  const result = (await read(path))?.[coin];
  const value = result?.[{'price':'usd','24h volume':'usd_24h_vol','24h change':'usd_24h_change'}[kind]];
  const stamp = result?.last_updated_at;
  if (!Number.isFinite(value) || (kind !== '24h change' && value < 0) || !Number.isSafeInteger(stamp) || stamp <= 0 || stamp > now/1000+300)
    return {title:'No verified '+kind+' observation for CoinGecko ID “'+coin+'”.',sources:[path]};
  return {coin,title:coin+' '+kind+' is '+(kind==='24h change'?value.toFixed(2)+'%':usd(value))+'.',
    detail:'CoinGecko aggregate across markets · provider observation '+new Date(stamp*1000).toISOString()+'.'+(now/1000-stamp>900?' This observation is over 15 minutes old.':''),sources:[path]};
}
