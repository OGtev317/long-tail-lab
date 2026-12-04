// Follow-through views for the home page and the follow-up page:
// - a ticket for each followed story;
// - a timeline of its promised check;
// - the usual-range bar (the same hours on the previous seven days);
// - SnarkBytes's log of its own checks.
// Built with DOM and SVG APIs only. SVG colors are attributes, so a saved snapshot keeps them.
// Every figure comes from the saved evidence the server returns.
const SVG = 'http://www.w3.org/2000/svg';
const HOUR = 3600, LATE = 2*60000;
const COMPLETE = new Set(['rose','fell','flat']);
const INK = '#112139', MUTED = '#526784', ORANGE = '#e0480f', DEEP = '#b8390a';

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function shape(tag, attributes, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}
export function money(n) {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const [scale, unit] = abs >= 1e9 ? [1e9,'B'] : abs >= 1e6 ? [1e6,'M'] : abs >= 1e3 ? [1e3,'K'] : [1,''];
  return (n < 0 ? '−$' : '$') + (abs/scale).toFixed(scale === 1 ? 0 : 2) + unit;
}
const clock = ms => new Date(ms).toISOString().slice(11,16)+' UTC';
const seconds = ms => new Date(ms).toISOString().slice(11,19)+' UTC';
const date = ms => new Date(ms).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});
function until(ms) {
  if (ms <= 0) return 'due now';
  if (ms < 3600000) return 'in '+Math.ceil(ms/60000)+' min';
  return 'in '+Math.floor(ms/3600000)+' h '+Math.round(ms%3600000/60000)+' min';
}

/** The same UTC windows the server measures: three hours before and after, without the publication hour. */
export function windowsFor(time) {
  const beforeEnd = Math.floor(time/3600000)*HOUR, afterStart = Math.ceil(time/3600000)*HOUR;
  return {beforeStart:beforeEnd-3*HOUR, beforeEnd, afterStart, afterEnd:afterStart+3*HOUR};
}

/** What a follow-up's stamp says: its state, a tone and one line about its next promise. */
export function stateOf(claim, now) {
  if (claim.next === null && !COMPLETE.has(claim.status)) return {stamp:'Closed',tone:'warn',note:'SnarkBytes ended its seven-day follow-up without a completed check.'};
  if (claim.retrying) return {stamp:'Retrying', tone:'warn', note:'The last data request failed. Next try '+clock(claim.next)+'.'};
  if (claim.status === 'pending') return {stamp:'Waiting', tone:'wait', note:'SnarkBytes checks at '+clock(claim.next)+', '+until(claim.next-now)+'.'};
  if (claim.status === 'queued') return {stamp:'Queued', tone:'wait', note:'The window has closed. SnarkBytes checks at its next turn.'};
  if (!COMPLETE.has(claim.status)) return {stamp:'Incomplete', tone:'warn', note:'Some hours are missing, so no figure is published. Next try '+clock(claim.next)+'.'};
  const last = claim.lastCheck;
  const note = !last ? 'Checked.' : 'Checked at '+clock(last.ran)+(last.ran-last.due > LATE ? ', '+Math.round((last.ran-last.due)/60000)+' min after it was due.' : ', on time.');
  return {stamp:'Checked', tone:'done', note};
}
function stamp(state) {
  return el('span', state.stamp, 'stamp tone-'+state.tone);
}

/** The promise in one line: the hours before, the publication, the hours after and the check. */
export function timeline(claim, now) {
  const w = claim.plan?.window ?? windowsFor(claim.articleTime);
  const start = w.beforeStart, end = w.afterEnd, x = t => 12 + (t-start)/(end-start)*284;
  const checked = COMPLETE.has(claim.status), failed = !checked && !['pending','queued'].includes(claim.status);
  const label = 'Before: '+clock(w.beforeStart*1000)+' to '+clock(w.beforeEnd*1000)+'. Published '+clock(claim.articleTime)+
    '. After: '+clock(w.afterStart*1000)+' to '+clock(w.afterEnd*1000)+'. Check '+(checked ? 'done' :
      claim.next===null ? 'closed' : 'due '+clock(claim.plan?.firstDue ?? end*1000))+'.';
  const root = shape('svg', {viewBox:'0 0 320 52', class:'follow-timeline', role:'img', 'aria-label':label});
  const text = (value, cx, y, anchor='middle') => shape('text', {x:cx, y, 'text-anchor':anchor, 'font-size':9, 'font-family':'ui-monospace, monospace', fill:MUTED}, value);
  root.append(
    shape('line', {x1:12, x2:296, y1:26, y2:26, stroke:'#9fb0c6', 'stroke-width':1.5}),
    shape('rect', {x:x(w.beforeStart), y:20, width:x(w.beforeEnd)-x(w.beforeStart), height:12, rx:3, fill:'#d3ddeb'}),
    shape('rect', {x:x(w.afterStart), y:20, width:x(w.afterEnd)-x(w.afterStart), height:12, rx:3, fill:'#fbd5c3'}),
    text('3h before', (x(w.beforeStart)+x(w.beforeEnd))/2, 47), text('3h after', (x(w.afterStart)+x(w.afterEnd))/2, 47));
  const pin = x(claim.articleTime/1000);
  root.append(shape('line', {x1:pin, x2:pin, y1:12, y2:34, stroke:INK, 'stroke-width':1.5}),
    shape('circle', {cx:pin, cy:10, r:4, fill:INK}), text('published', pin-7, 13, 'end'));
  const nowSeconds = now/1000;
  if (!checked && nowSeconds > start && nowSeconds < end) {
    root.append(shape('line', {x1:x(nowSeconds), x2:x(nowSeconds), y1:14, y2:38, stroke:ORANGE, 'stroke-width':2, 'stroke-dasharray':'3 2'}));
  }
  const cx = x(end), mark = `M${cx} 18 L${cx+8} 26 L${cx} 34 L${cx-8} 26 Z`;
  root.append(shape('path', {d:mark, fill:checked ? '#15803d' : failed ? '#b45309' : '#f9fbfd', stroke:checked ? '#15803d' : failed ? '#b45309' : DEEP, 'stroke-width':2}),
    text(checked ? 'checked' : 'check', cx, 47));
  return root;
}

/** One sentence on where the story's hours fall among the same hours on earlier days. */
export function usualSentence(usual) {
  if (!usual) return null;
  if (usual.status !== 'measured') return 'Not enough earlier days to compare: '+usual.complete+' of 7 were complete.';
  const {after, complete} = usual, days = complete+' previous days';
  if (after.position === 'above') return 'Higher than on any of the '+days+' at the same hours.';
  if (after.position === 'below') return 'Lower than on any of the '+days+' at the same hours.';
  return 'Within the usual range: higher than '+after.higherThan+' of the '+days+'.';
}
function afterSentence(usual) {
  const {after, complete} = usual, days = complete+' previous days';
  if (after.position === 'above') return 'In the 3 hours after publication, volume was higher than on any of the '+days+' at the same hours.';
  if (after.position === 'below') return 'In the 3 hours after publication, volume was lower than on any of the '+days+' at the same hours.';
  return 'In the 3 hours after publication, volume was within the usual range for those hours: higher than on '+after.higherThan+' of the '+days+'.';
}
function changeSentence(usual) {
  const {change, complete} = usual;
  if (change.position === 'above') return 'The rise from the hours before was larger than on any of those '+complete+' days.';
  if (change.position === 'below') return 'The change from the hours before was smaller than on any of those '+complete+' days.';
  return 'The change from the hours before was within their range, larger than on '+change.higherThan+' of them.';
}

/** The usual-range bar: earlier days as a band, their median as a line, the story's hours as a dot. */
export function usualBar(usual, {note = true} = {}) {
  if (!usual) return null;
  const box = el('div', undefined, 'usual');
  if (usual.status !== 'measured') { box.append(el('p', usualSentence(usual), 'usual-note')); return box; }
  const {after} = usual;
  const low = Math.min(after.min, after.value), high = Math.max(after.max, after.value), pad = (high-low)*0.08 || 1;
  const x = v => 10 + (v-(low-pad))/((high+pad)-(low-pad))*300;
  const color = {above:ORANGE, within:'#3b5b8c', below:MUTED}[after.position];
  const root = shape('svg', {viewBox:'0 0 320 30', class:'usual-bar', role:'img', 'aria-label':usualSentence(usual)});
  root.append(shape('line', {x1:10, x2:310, y1:15, y2:15, stroke:'#c9d4e2', 'stroke-width':2, 'stroke-linecap':'round'}),
    shape('rect', {x:x(after.min), y:9, width:Math.max(3, x(after.max)-x(after.min)), height:12, rx:6, fill:'#b9c7da'}),
    shape('line', {x1:x(after.median), x2:x(after.median), y1:6, y2:24, stroke:INK, 'stroke-width':2}),
    shape('circle', {cx:x(after.value), cy:15, r:6.5, fill:color, stroke:'#ffffff', 'stroke-width':2}));
  const legend = el('p', undefined, 'usual-legend');
  legend.append(el('span', 'Previous days '+money(after.min)+'–'+money(after.max)), el('span', 'median '+money(after.median)), el('span', 'after the story '+money(after.value)));
  box.append(root, ...(note ? [el('p', usualSentence(usual), 'usual-note')] : []), legend);
  return box;
}

/** SnarkBytes's log on the home page: what it promised across every story and how it kept those promises. */
export function promiseStrip(node, promises) {
  if (!node) return;
  node.hidden = !promises;
  if (!promises) return;
  const {checks, late, following, next} = promises;
  const parts = [following+(following === 1 ? ' story' : ' stories')+' followed'];
  if (checks) parts.push(checks+(checks === 1 ? ' check' : ' checks')+' run', (checks-late)+' on time'+(late ? ', '+late+' late' : ''));
  else parts.push('no checks due yet');
  if (next) parts.push('next check '+clock(next));
  node.replaceChildren(el('b', 'SnarkBytes’s log'), ...parts.map(part => el('span', part)));
}

export function planNote(plan) {
  if (!plan) return null;
  const scheduled = date(plan.scheduledAt)+', '+seconds(plan.scheduledAt);
  const due = date(plan.firstDue)+', '+seconds(plan.firstDue);
  return el('p', (plan.scheduledBeforeClose ?
    'Scheduled before the window closed on ' : 'Scheduled after the window closed on ')+scheduled+'. First check due '+due+'.', 'ticket-note');
}

function followCard(story, now) {
  const claim = story.claim, state = stateOf(claim, now);
  const card = el('article', undefined, 'follow-card ticket tone-'+state.tone);
  const head = el('div', undefined, 'ticket-head');
  head.append(el('small', story.publisher+' · '+date(story.time)+', '+clock(story.time)), stamp(state));
  const question = el('p', undefined, 'follow-question');
  question.append(el('span', 'Market context'), document.createTextNode('How did '+(claim.plan?.market ?? 'SOL/USDC')+' volume change around publication?'));
  card.append(head, el('h3', story.title), timeline(claim, now), question);
  const timing = planNote(claim.plan);
  if (timing) card.append(timing);
  if (COMPLETE.has(claim.status)) {
    const result = el('p', undefined, 'follow-result');
    const change = claim.before > 0 ? (claim.after/claim.before-1)*100 : null;
    result.append(el('strong', money(claim.before)+' → '+money(claim.after)),
      el('span', change === null ? 'two SOL/USDC pools' : (change >= 0 ? '+' : '−')+Math.abs(change).toFixed(0)+'% · two SOL/USDC pools'));
    card.append(result);
    const usual = usualBar(claim.usual);
    if (usual) card.append(usual);
  }
  card.append(el('p', state.note, 'ticket-note'));
  const link = el('a', 'Open follow-up', 'ticket-link');
  link.href = '/claim?id='+encodeURIComponent(claim.id);
  link.append(el('span', ' →'));
  link.lastChild.setAttribute('aria-hidden', 'true');
  card.append(link);
  return card;
}
export function renderFollow(container, stories, now = Date.now()) {
  container.replaceChildren(...stories.map(story => followCard(story, now)));
}

/** The follow-up page: the usual range in full, with every earlier day's figures. */
export function usualSection(result, articleTime) {
  const {usual} = result;
  if (!usual || !COMPLETE.has(result.status)) return null;
  const section = el('section', undefined, 'usual-section');
  section.append(el('h3', 'Was this unusual for the time of day?'));
  if (usual.status === 'measured') {
    section.append(el('p', afterSentence(usual)+' '+changeSentence(usual)));
  }
  section.append(usualBar(usual, {note:usual.status !== 'measured'}));
  const table = el('table', undefined, 'usual-table');
  const w = windowsFor(articleTime);
  table.append(el('caption', 'Combined USD volume in the two pools at the same UTC hours each day. Before: '+
    clock(w.beforeStart*1000)+'–'+clock(w.beforeEnd*1000)+'. After: '+clock(w.afterStart*1000)+'–'+clock(w.afterEnd*1000)+'.'));
  const head = el('tr');
  for (const name of ['Day','Before','After','Change']) head.append(el('th', name));
  table.append(head);
  const row = (label, before, after, mark) => {
    const tr = el('tr', undefined, mark);
    tr.append(el('th', label));
    if (before === null) { const cell = el('td', 'Incomplete: a missing or repeated hour'); cell.colSpan = 3; tr.append(cell); }
    else tr.append(el('td', money(before)), el('td', money(after)), el('td', (after-before >= 0 ? '+' : '')+money(after-before)));
    return tr;
  };
  table.append(row(date(articleTime)+' (story)', result.before, result.after, 'story-day'));
  for (const d of usual.days) table.append(row(date(articleTime-d.daysBefore*86400000), d.before, d.after));
  const scroll = el('div', undefined, 'usual-scroll');
  scroll.append(table);
  section.append(scroll, el('small', 'A day with any missing or repeated hour is left out. At least five complete days are needed to compare.'));
  return section;
}

/** The follow-up page: every promise SnarkBytes made for this story and when it kept it. */
export function logSection(log) {
  if (!log?.length) return null;
  const section = el('section', undefined, 'promise-log');
  section.append(el('h3', 'SnarkBytes’s log'), el('p', 'Each check SnarkBytes promised for this story, when it was due and when it ran.'));
  const list = el('ol');
  for (const entry of log.slice(-12)) {
    const item = el('li', undefined, 'log-'+entry.event);
    if (entry.event === 'scheduled') item.append(el('b', 'Scheduled'), el('span', 'first check due '+seconds(entry.due)), el('small', 'set at '+seconds(entry.at)));
    else if (entry.event === 'closed') item.append(el('b', 'Closed'), el('span', 'seven days after publication'), el('small', seconds(entry.at)));
    else {
      const late = entry.ran-entry.due > LATE;
      item.append(el('b', late ? 'Ran late' : 'Ran on time'), el('span', 'due '+seconds(entry.due)+' · ran '+seconds(entry.ran)),
        el('small', (entry.failed ? 'data request failed · ' : '')+({rose:'volume rose',fell:'volume fell',flat:'volume unchanged',insufficient:'coverage incomplete',pending:'window still open',error:'could not run'}[entry.status] ?? entry.status)+
          ' · edition '+entry.edition));
      if (late) item.classList.add('late');
    }
    list.append(item);
  }
  section.append(list);
  if (log.length > 12) section.append(el('small', (log.length-12)+' earlier entries are kept in the saved evidence.'));
  return section;
}
