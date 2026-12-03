import assert from 'node:assert/strict';
import test from 'node:test';
import {priceHistory} from '../src/price-history.mjs';
const now=Date.UTC(2026,11,2,12),day=86400000;
test('explorer uses the selected USD window and actual valid samples in chronological order',async()=>{
  const read=async path=>{
    assert.equal(path,'/coins/bitcoin/market_chart?vs_currency=usd&precision=full&days=1');
    return {prices:[[now,5],[now-day,4],[now-day-1,8],[now+1000,1],[now-20,null],[now-10,-1],[now,6]]};
  };
  const result=await priceHistory('bitcoin','1',read,now);
  assert.deepEqual(result.points,[[now-day,4],[now,6]]);
  assert.equal(result.sources.length,1);
});
test('invalid coin or range makes no request, sparse history stays sparse',async()=>{
  for(const [coin,days] of [['x/y','1'],['btc','max'],[null,'7']]){
    await assert.rejects(priceHistory(coin,days,()=>assert.fail()),RangeError);
  }
  assert.deepEqual((await priceHistory('bitcoin','7',async()=>({prices:[]}))).points,[]);
});
