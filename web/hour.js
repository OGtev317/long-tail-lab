const params=new URLSearchParams(location.search);
const edition=new URLSearchParams({id:params.get('id'),v:params.get('v')});
const back=document.getElementById('back');
back.href='/claim?'+edition+'#pulse-'+encodeURIComponent(params.get('hour'));
back.textContent='Back to this chart hour';
const host=document.getElementById('trades'),status=document.getElementById('hour-status');
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
const utc=ms=>new Date(ms).toISOString().replace('T',' ').replace(/\.000Z$/,' UTC');
const tokens=new Map([
  ['So11111111111111111111111111111111111111112',['wrapped SOL',9]],
  ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',['USDC',6]]
]);
function quantity(units,mint){
  const token=tokens.get(mint);
  if(!token || typeof units!=='string' || !/^\d{1,20}$/.test(units))return null;
  const [label,decimals]=token;
  const digits=units.padStart(decimals+1,'0');
  const whole=digits.slice(0,-decimals),fraction=digits.slice(-decimals).replace(/0+$/,'');
  return whole+(fraction?'.'+fraction:'')+' '+label;
}

async function request(path,query){
  const response=await fetch(path+'?'+query,{headers:{'X-Pool-Brief':'desk'}});
  const result=await response.json();
  if(!response.ok)throw Error(result.error || 'The lookup is unavailable.');
  return result;
}
function checkButton(row){
  const button=node('button','Check swap on Solana');
  const text=node('small','');text.setAttribute('role','status');
  button.onclick=async()=>{
    button.disabled=true;text.textContent='Checking finalized transaction…';
    try{
      const q=new URLSearchParams(params);q.set('row',row.id);
      const tx=await request('/api/hour-tx',q);
      if(tx.status==='unavailable'){text.textContent='The RPC returned no finalized transaction.';return;}
      const block=tx.blockTime===null?' Solana block time unavailable.':
        ' Solana block time '+utc(tx.blockTime*1000)+' · '+(tx.hourStatus==='inside'?'Inside chart hour.':'Outside chart hour.');
      let orca='';
      if(tx.orca?.status==='matched'){
        const location=tx.orca.innerIndex===null?'direct instruction '+(tx.orca.index+1):
          'inner instruction '+(tx.orca.innerIndex+1)+' under instruction '+(tx.orca.index+1);
        const hop=tx.orca.hop===null?'':' · hop '+tx.orca.hop;
        orca=' Orca Whirlpool swap matched this row’s two token amounts · '+tx.orca.instruction+' · '+location+hop+'.';
      }else if(tx.orca?.status==='ambiguous'){
        orca=' Orca Whirlpool evidence is ambiguous for this row.';
      }else if(tx.orca?.poolInstructions){
        orca=' Orca Whirlpool swap instruction found for this pool. Row match unconfirmed.';
      }else if(tx.orca){
        orca=' Orca Whirlpool swap unconfirmed.';
      }
      text.textContent=(tx.status==='finalized-success'?'Finalized successfully':'Finalized with an execution error')+
        ' at slot '+tx.slot+'. '+(tx.slotMatches?'Slot matches CoinGecko.':'Slot differs from CoinGecko.')+block+
        ' Pool in listed instruction accounts: '+(tx.poolInInstructions?'yes':'unconfirmed')+
        '. Both mints in transaction balance records: '+(tx.bothMints?'yes':'unconfirmed')+'.'+orca;
    }catch{text.textContent='Solana RPC unavailable. You can retry or open Explorer.';}
    finally{button.disabled=false;}
  };
  return [button,text];
}
function show(r){
  status.textContent=r.complete?'All CoinGecko pages retrieved':'Partial coverage · '+r.error;
  host.append(node('p',utc(r.hour*1000)+' to '+utc((r.hour+3600)*1000)),node('code',r.pool));
  if(r.summary){
    const s=r.summary;
    host.append(node('h2',s.topShare===null?'Zero reported USD turnover':
      'The largest '+s.topCount+' of '+r.count.toLocaleString()+' swaps accounted for '+s.topShare.toFixed(1)+'% of volume.'),
      node('p','Trade sum '+usd(s.total)+' · Saved candle '+usd(r.candle)+' · Difference '+usd(s.difference)),
      node('small','Difference is the trade sum minus the saved candle. USD amounts are CoinGecko valuations. Swaps count by trade ID; several swaps can share a transaction.'));
  }else{
    host.append(node('p',r.count+' distinct rows observed so far. A full comparison needs every page.'));
    const retry=node('button','Retry inspection');retry.onclick=()=>location.reload();host.append(retry);
  }
  const evidence=node('details','');evidence.append(node('summary','Request and coverage'),node('code',r.source),
    node('p',r.pages+' validated pages · checked '+utc(r.retrieved)+'. Includes provider-flagged anomalous trades. Each page follows the previous cursor.'));
  host.append(evidence);
  if(r.complete){
    const download=node('a','Download trade evidence (JSON)');
    download.href=URL.createObjectURL(new Blob([JSON.stringify(r)],{type:'application/json'}));
    download.download='snarkbytes-trades-'+r.pool+'-'+r.hour+'.json';host.append(download);
  }
  if(!r.count)return;
  const list=node('ol',''),pager=node('div',''),prev=node('button','Previous'),next=node('button','Next'),count=node('span','');
  list.className='swap-list';pager.className='swap-pages';
  pager.append(prev,count,next);host.append(node('h3','Swaps by reported USD value'),pager,list);
  let page=0;
  function draw(){
    const first=page*20,last=Math.min(first+20,r.count);
    prev.disabled=first===0;next.disabled=last>=r.count;
    count.textContent=(first+1)+'–'+last+' of '+r.count;list.replaceChildren();list.start=first+1;
    for(const row of r.trades.slice(first,last)){
      const entry=node('li',''),link=node('a','Open transaction in Solana Explorer');
      link.href='https://explorer.solana.com/tx/'+row.signature;link.target='_blank';link.rel='noopener noreferrer';
      entry.append(node('strong',usd(Number(row.usd))),node('small',utc(row.time)+' · slot '+row.slot));
      const from=quantity(row.fromUnits,row.from),to=quantity(row.toUnits,row.to);
      if(from && to)entry.append(node('small',from+' → '+to));
      entry.append(link);
      if(r.complete)entry.append(...checkButton(row));list.append(entry);
    }
  }
  prev.onclick=()=>{page--;draw();};next.onclick=()=>{page++;draw();};draw();
}
try{show(await request('/api/hour-trades',params));}catch(error){status.textContent=error.message;}
