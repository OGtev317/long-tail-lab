export async function priceHistory(coin, days, read, now = Date.now()) {
  if (typeof coin !== 'string' || !/^[a-z0-9][a-z0-9-]{0,90}$/.test(coin) || !['1','7'].includes(days)) {
    throw new RangeError('Choose a coin and either one or seven days.');
  }
  const path='/coins/'+coin+'/market_chart?vs_currency=usd&precision=full&days='+days;
  const response=await read(path);
  if (!Array.isArray(response?.prices)) throw Error('CoinGecko returned unreadable price history.');
  const start=now-Number(days)*86400000;
  const samples=new Map();
  for (const row of response.prices) {
    if (!Array.isArray(row)) continue;
    const [time,price]=row;
    if (!Number.isSafeInteger(time) || time<start || time>now || !Number.isFinite(price) || price<=0) continue;
    samples.set(time, price);
  }
  return {points:[...samples].sort(([a],[b])=>a-b),sources:[path],retrieved:new Date(now).toISOString()};
}
