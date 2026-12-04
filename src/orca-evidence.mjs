import {createHash} from 'node:crypto';

export const sol='So11111111111111111111111111111111111111112';
export const usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const whirlpool='whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc';
const tokenProgram='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const maxUnits=2n**64n-1n;

function tokenUnits(units){
  return typeof units==='string' && /^[1-9]\d{0,19}$/.test(units) && BigInt(units)<=maxUnits ? units : null;
}

export function providerUnits(value,mint){
  const decimals=mint===sol?9:mint===usdc?6:null;
  if(decimals===null || typeof value!=='string' || !/^\d{1,20}(?:\.\d{1,32})?$/.test(value))return null;
  const [whole,fraction='']=value.split('.');
  if(/[1-9]/.test(fraction.slice(decimals)))return null;
  return tokenUnits((whole+fraction.slice(0,decimals).padEnd(decimals,'0')).replace(/^0+/,''));
}

// Orca Whirlpool account layouts: each leg lists the pool and its two vault positions.
const swaps=new Map([
  ['swap',42,[[2,4,6]]],
  ['swap_v2',43,[[4,8,10]]],
  ['two_hop_swap',59,[[2,5,7],[3,9,11]]],
  ['two_hop_swap_v2',60,[[0,8,9],[1,10,11]]]
].map(([name,minBytes,legs])=>[
  createHash('sha256').update('global:'+name).digest('hex').slice(0,16),{name,minBytes,legs}
]));

function decodeSwap(data){
  if(typeof data!=='string' || data.length<42 || data.length>2048)return;
  let number=0n;
  for(const char of data){
    const digit=alphabet.indexOf(char);
    if(digit<0)return;
    number=number*58n+BigInt(digit);
  }
  const hex=number.toString(16);
  const padded=hex.padStart(hex.length+hex.length%2,'0');
  const bytes='00'.repeat(data.match(/^1*/)[0].length)+(number===0n?'':padded);
  const swap=swaps.get(bytes.slice(0,16));
  if(swap && bytes.length>=swap.minBytes*2)return swap;
}

function instructionTree(message,groups){
  if(!Array.isArray(message?.instructions) || !Array.isArray(groups))return null;
  const entry=(instruction,index,innerIndex)=>({instruction,index,innerIndex,children:[]});
  const top=message.instructions.map((i,index)=>entry(i,index,null));
  const all=[...top],seen=new Set();
  for(const group of groups){
    const {index,instructions}=group;
    if(!Number.isInteger(index) || !top[index] || seen.has(index) || !Array.isArray(instructions))return null;
    seen.add(index);
    const stack=[top[index]];
    for(const [innerIndex,instruction] of instructions.entries()){
      const depth=instruction?.stackHeight;
      if(!Number.isInteger(depth) || depth<2 || depth>stack.length+1)return null;
      stack.length=depth-1;
      const child=entry(instruction,index,innerIndex);
      stack.at(-1).children.push(instruction);
      stack.push(child);
      all.push(child);
    }
  }
  return all;
}

function accountMints(message,meta){
  const mints=new Map();
  for(const balance of [...(meta.preTokenBalances??[]),...(meta.postTokenBalances??[])]){
    const key=message.accountKeys?.[balance.accountIndex];
    const address=typeof key==='string'?key:key?.pubkey;
    if(!address || typeof balance.mint!=='string')continue;
    mints.set(address,mints.has(address) && mints.get(address)!==balance.mint?null:balance.mint);
  }
  return mints;
}

function matchesTransfers(children,input,output,trade){
  const transfers=children.flatMap(i=>{
    if(i?.programId!==tokenProgram || !['transfer','transferChecked'].includes(i.parsed?.type))return [];
    const info=i.parsed.info;
    return info?[info]:[];
  });
  const touches=(t,vault)=>t.source===vault || t.destination===vault;
  const incoming=transfers.filter(t=>touches(t,input));
  const outgoing=transfers.filter(t=>touches(t,output));
  if(incoming.length!==1 || outgoing.length!==1)return false;
  const [from]=incoming,[to]=outgoing;
  const amount=t=>tokenUnits(t.tokenAmount?.amount??t.amount);
  return from!==to && from.destination===input && typeof from.source==='string' && from.source!==input &&
    to.source===output && typeof to.destination==='string' && to.destination!==output &&
    (!from.mint || from.mint===trade.from) && (!to.mint || to.mint===trade.to) &&
    amount(from)===trade.fromUnits && amount(to)===trade.toUnits;
}

export function orcaEvidence({transaction:{message},meta},pool,trade,eligible,duplicateAmounts){
  const instructions=instructionTree(message,meta.innerInstructions);
  if(!instructions)return {status:'unconfirmed',poolInstructions:0};
  const mints=accountMints(message,meta);
  const matches=[];
  let poolInstructions=0;
  for(const {instruction,index,innerIndex,children} of instructions){
    const accounts=instruction?.accounts;
    if(instruction?.programId!==whirlpool || !Array.isArray(accounts))continue;
    const swap=decodeSwap(instruction.data);
    if(!swap)continue;
    const leg=swap.legs.findIndex(([position])=>accounts[position]===pool);
    if(leg===-1)continue;
    poolInstructions++;
    if(!eligible || !tokenUnits(trade.fromUnits) || !tokenUnits(trade.toUnits))continue;
    const [,a,b]=swap.legs[leg];
    const vaults=[accounts[a],accounts[b]];
    const input=vaults.find(vault=>mints.get(vault)===trade.from);
    const output=vaults.find(vault=>mints.get(vault)===trade.to);
    if(input && output && matchesTransfers(children,input,output,trade)){
      matches.push({instruction:swap.name,index,innerIndex,hop:swap.legs.length===2?leg+1:null});
    }
  }
  if(matches.length===1 && !duplicateAmounts)return {status:'matched',poolInstructions,...matches[0]};
  return {status:matches.length?'ambiguous':'unconfirmed',poolInstructions};
}
