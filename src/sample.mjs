import {hours,windowClose} from './market.mjs';

// Deliberately invented identities, venues and prices. This reader never uses a network.
export const sampleMint = '1'.repeat(31)+'2';
export const sampleTime = Date.UTC(2026,11,2,17,5);
const other = '1'.repeat(31)+'3';
const addresses = ['4','5'].map(last=>'1'.repeat(31)+last);

export async function sampleRead(path) {
  const token = address=>({data:{id:'solana_'+address}});
  if (path.startsWith('/onchain/networks/solana/tokens/')) {
    return {data:addresses.map((address,i)=>({
      type:'pool',id:'solana_'+address,
      attributes:{address,name:i?'Sample pool B':'Sample pool A',reserve_in_usd:i?'20000':'300000'},
      relationships:{dex:{data:{id:'Simulated venue '+(i?'B':'A')}},base_token:token(i?other:sampleMint),quote_token:token(i?sampleMint:other)}
    }))};
  }
  const url = new URL(path,'https://fixture.invalid');
  const i=addresses.indexOf(url.pathname.split('/')[5]);
  if (i<0 || url.searchParams.get('token') !== (i?'quote':'base')) throw Error('Unknown fixture request.');
  const end=windowClose(sampleTime);
  const rows=Array.from({length:hours},(_,j)=>{
    const open=1+j*(i?0.05:0.005),close=1+(j+1)*(i?0.05:0.005);
    return [end-(hours-j)*3600,open,close,open,close,1000];
  }).reverse();
  // As CoinGecko does, meta.base names the requested token, here the sample mint on either side of the pool.
  return {data:{attributes:{ohlcv_list:rows}},meta:{base:{address:sampleMint},quote:{address:other}}};
}
