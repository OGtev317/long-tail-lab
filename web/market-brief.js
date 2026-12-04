import {windowLabel} from './coverage.js';
import {money} from './follow.js';

const directions = {rose:'rose',fell:'fell',flat:'was unchanged'};

/** Derive the reader's takeaway from the recorded windows and sampled pools. */
export function marketBrief({status,before,after,pools,usual,market='SOL/USDC'}) {
  if (!Object.hasOwn(directions,status) || ![before,after].every(Number.isFinite) || pools?.length!==2) return null;
  const movement = 'Combined volume '+directions[status]+' from '+money(before)+' to '+money(after)+
    ' across two sampled '+(market ?? 'Solana')+' pools.';
  const notes = [];
  if (usual?.status==='measured') {
    const relation = {above:'above',below:'below',within:'within'}[usual.after.position];
    notes.push('The after-window volume was '+relation+' the same-hours range from '+usual.complete+
      ' prior days ('+money(usual.after.min)+'–'+money(usual.after.max)+').');
  } else if (usual?.status==='insufficient') {
    notes.push('The historical comparison needs more complete days ('+usual.complete+' of 7 available).');
  }
  if (status==='rose') {
    const [leader,other] = [...pools].sort((a,b)=>b.change-a.change);
    const name = leader.name+' ('+leader.venue+')';
    if (other.change<=0) notes.push('Only '+name+' recorded an increase.');
    else if (leader.change>other.change && Number.isFinite(leader.shareOfGains)) {
      const percent = leader.shareOfGains*100;
      const label = percent>99.9 && percent<100 ? 'more than 99.9%' : percent.toFixed(1)+'%';
      notes.push(name+' accounted for '+label+' of the volume gains in the two pools.');
    } else if (leader.change===other.change) notes.push('The two pools contributed equally to the increase.');
  }
  return {movement,notes};
}

export function citation(finding) {
  const brief = marketBrief(finding);
  if (!brief) return '';
  const {story,window,version} = finding;
  return [
    'SnarkBytes · Solana market brief, edition '+version,
    story.title+' · '+story.publisher,
    brief.movement,...brief.notes,
    'Before: '+windowLabel(window.beforeStart,window.beforeEnd),
    'After: '+windowLabel(window.afterStart,window.afterEnd),
    'The comparison measures market activity around publication. Establishing cause requires separate evidence.',
    'Data provided by CoinGecko · https://www.coingecko.com/en/api',
  ].join('\n');
}
