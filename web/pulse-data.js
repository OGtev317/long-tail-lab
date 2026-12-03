// Construct the chart from the same frozen windows and pool volumes used by offline replay.
const hour = 3600;
const sol = 'So11111111111111111111111111111111111111112';
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export function pulseData({inputs,result}) {
  if (!['sol-usdc-volume-v2','sol-usdc-volume-v3'].includes(inputs.formula) || !['rose','fell','flat'].includes(result.status)) return null;
  const {window,pools} = result;
  if (pools.length !== 2) return null;
  const times = pools[0].hourly.map(([time])=>time);
  const captures = pools.map(pool=>inputs.charts.find(c=>c.path.startsWith('/onchain/networks/solana/pools/'+pool.address+'/ohlcv/hour?')));
  const prices = pools.map((pool,i)=>{
    const capture=captures[i], meta=capture?.data?.meta;
    if (!capture || !meta) return [];
    const params=new URLSearchParams(capture.path.split('?')[1]);
    const other=pool.side==='base'?'quote':'base';
    if (params.get('currency')!=='usd' || params.get('token')!==pool.side ||
        meta[pool.side]?.address!==sol || meta[other]?.address!==usdc) return [];
    const rows=capture.data.data.attributes.ohlcv_list;
    return times.map(t=>{
      const candle=rows.find(row=>row[0]===t);
      if (!candle) return null;
      const [,open,high,low,close,volume]=candle;
      if (!(volume>0) || ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0) ||
          low>Math.min(open,close) || high<Math.max(open,close)) return null;
      return {low,high,close};
    });
  });
  // Use one identified pool for the entire line. Never splice prices across venues.
  const priceIndex=prices.findIndex(series=>series.some(Boolean));
  const hours=times.map((time,i)=>{
    const volumes=pools.map(p=>p.hourly.find(([t])=>t===time)?.[1]);
    return {time,volumes,total:volumes[0]+volumes[1],price:prices[priceIndex]?.[i]??null};
  });
  return {window,hours,priceIndex,peak:Math.max(...hours.map(h=>h.total))};
}
