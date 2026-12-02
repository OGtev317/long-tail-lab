const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6});
const iso=seconds=>new Date(seconds*1000).toISOString().replace('.000Z','Z');
const series=n=>(n>0?'+':'')+n.toFixed(2)+'%';

function poolSection(pool) {
  const line=pool.evidence?series(pool.move):'Unavailable';
  const evidence=pool.evidence ? '<table><thead><tr><th>Hour (UTC)</th><th>Open (USD)</th><th>Close (USD)</th></tr></thead><tbody>'+
    pool.evidence.map(row=>'<tr><td>'+iso(row.time).slice(11,16)+'</td><td>'+escape(row.open)+'</td><td>'+escape(row.close)+'</td></tr>').join('')+'</tbody></table>' :
    '<p>'+escape(pool.reason)+'</p>';
  return '<article><h2>'+escape(pool.name)+'</h2><strong>'+line+'</strong><p>'+escape(pool.venue)+' · '+usd(pool.reserve)+' reported reserves</p><details><summary>Inspect source and observations</summary><p>Pool address</p><code>'+escape(pool.address)+'</code><p>CoinGecko request</p><code>'+escape(pool.chart)+'</code>'+evidence+'</details></article>';
}

export function render(report) {
  const sample=report.mode==='synthetic';
  const headline=report.gap===null?'Insufficient coverage for a comparison':report.gap.toFixed(2)+' percentage points apart';
  const explanation=report.gap===null?'Two pools with six consecutive completed trading hours are required.':
    'From the first open to the last close, the deeper pool moved '+series(report.pools[0].move)+' and the second pool moved '+series(report.pools[1].move)+'.';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Solana pool comparison</title>'+
  '<style>*{box-sizing:border-box}body{margin:0;background:#f7f5ee;color:#192e26;font:16px/1.55 system-ui}main{max-width:950px;margin:auto;padding:clamp(20px,6vw,72px)}header,footer{padding:16px 0;border-top:2px solid #184738}header{display:flex;gap:12px;flex-wrap:wrap;justify-content:space-between}h1{font:clamp(36px,6vw,68px)/1.05 Georgia,serif;letter-spacing:-.045em;max-width:740px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:18px;margin:28px 0}article{border:1px solid #9daea1;background:#fff;padding:20px;min-width:0}h2{font-size:21px}strong{font-size:32px;color:#115541}small,code{overflow-wrap:anywhere}code{font-size:13px}summary{cursor:pointer}td,th{text-align:left;padding:5px 8px;border-bottom:1px solid #ddd}table{width:100%;font-size:13px}a{color:#165342}footer{margin-top:32px}</style>'+
  '<main><header><b>Solana pool comparison</b><span>'+(sample?'Synthetic example · offline':'Live API snapshot')+'</span></header><h1>'+headline+'</h1><p>'+explanation+'</p>'+
  '<p>'+iso(report.start)+' to '+iso(report.end)+' (UTC)</p><section>'+report.pools.map(poolSection).join('')+'</section>'+
  '<details><summary>Mint, selection and calculation</summary><p>Mint</p><code>'+escape(report.mint)+'</code><p>Two pools with the highest reported USD reserves on the returned first page. Each change uses the selected mint’s USD candles. The gap is the absolute difference in percentage changes.</p><code>'+escape(report.path)+'</code></details>'+
  '<footer>'+(sample?'All pool names, addresses and figures on this example are synthetic.':'Data by <a href="https://www.coingecko.com/en/api">CoinGecko API</a>. Snapshot requested '+escape(report.asOf)+'.')+'</footer></main></html>';
}
