// A story that cannot be checked must not hold up the others. The desk checks at most two due
// stories a minute, oldest due first. A story whose saved plan names a formula this version
// does not run, as after a formula upgrade, is logged as a check that could not run and tried
// again later, and the next story's check runs on time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {claimId} from '../src/claim-check.mjs';
import {createClaimDesk} from '../src/claim-desk.mjs';

const minute = 60_000, hour = 60*minute;

test('a story whose plan names another formula is logged and retried, and never holds up the next story', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vision-plan-review-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  let now = Date.UTC(2026, 11, 3, 12, 10);
  // Offline: every CoinGecko read fails, which the desk records as a failed data request.
  const read = async () => { throw Object.assign(new Error('offline test'), {status: 503}); };
  const story = (title, time) => ({coin: 'solana', direct: true, title, url: `https://example.org/${title}`, time, publisher: 'Fixture'});
  // Both published in the same hour, so both windows close at 15:00 UTC.
  const a = story('a', Date.UTC(2026, 11, 3, 11, 40)), b = story('b', Date.UTC(2026, 11, 3, 11, 50));
  await (await createClaimDesk({directory: dir, read, clock: () => now})).tick([a, b]);
  // A's plan was saved by an older version with another formula.
  const file = join(dir, claimId(a)+'.json');
  const saved = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({...saved, plan: {...saved.plan, formula: 'sol-usdc-volume-v2'}}));
  now = Date.UTC(2026, 11, 3, 16, 10);
  const desk = await createClaimDesk({directory: dir, read, clock: () => now});
  // Forty minutes of one-minute cycles: every cycle completes.
  for (let i = 0; i < 40; i++, now += minute) await desk.tick([]);
  // Minutes from 16:10. Both first checks came due at 15:00, while the desk was stopped, so
  // they run late at 16:10. B's later checks, every 15 minutes while its data requests fail,
  // run when due.
  const at = time => (time - Date.UTC(2026, 11, 3, 16, 10))/minute;
  const checks = id => desk.lookup(id, null).log.filter(e => e.event === 'checked');
  assert.deepEqual(checks(claimId(b)).map(e => [at(e.due), at(e.ran), e.status]),
    [[-70, 0, 'insufficient'], [15, 15, 'insufficient'], [30, 30, 'insufficient']]);
  assert.deepEqual(checks(claimId(a)).map(e => [at(e.due), at(e.ran), e.status]),
    [[-70, 0, 'error'], [15, 15, 'error'], [30, 30, 'error']]);
  assert.equal(desk.summary(claimId(a)).retrying, true);
});
