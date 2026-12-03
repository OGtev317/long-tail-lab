import test from 'node:test';
import assert from 'node:assert/strict';
import {marketView} from '../src/markets-feed.mjs';

test('movers compare magnitude in the top 100 and keep signed values and missing observations distinct',async()=>{
  const data=await marketView('movers',async path=>{
    assert.match(path,/per_page=100/);
    return [3,-12,null,0].map((change,i)=>({id:String(i),name:'Coin '+i,price_change_percentage_24h:change}));
  });
  assert.deepEqual(data.rows.map(r=>r.change),[-12,3,0]);
  assert.equal(data.rows[0].price,null);
});
test('category views use fixed category IDs and reject unknown views before calling the provider',async()=>{
  for(const [view,id] of [['stablecoins','stablecoins'],['defi','decentralized-finance-defi'],['assets','tokenized-products']]){
    const report=await marketView(view,async path=>{assert.equal(new URL(path,'https://test.invalid').searchParams.get('category'),id);return [];});
    assert.deepEqual(report.rows,[]);
  }
  await assert.rejects(marketView('everything',()=>assert.fail()),RangeError);
});
