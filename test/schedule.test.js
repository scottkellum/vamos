import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CRON, shouldRebuild, startBuild } from '../src/schedule.js';

const live = (start) => async () => (start === 'down'
  ? { ok: false, status: 401 }
  : { ok: true, json: async () => ({ window: [start] }) });

test('the function schedule matches CRON', async () => {
  const src = await readFile(new URL('../netlify/functions/weekly-rebuild.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes(`schedule: '${CRON}'`), CRON);
});

test('02:00 Wednesday always rebuilds, for the edition starting Thursday', async () => {
  for (const at of ['2026-12-30T02:00:00Z', '2027-07-07T02:00:00Z']) {
    const r = await shouldRebuild({ now: new Date(at), site: 'https://x', fetcher: live('2026-12-31') });
    assert.equal(r.build, true, at);
  }
  const r = await shouldRebuild({ now: new Date('2026-12-30T02:00:00Z'), site: 'https://x', fetcher: live('2026-12-31') });
  assert.match(r.why, /2026-12-31/);
});

test('later runs retry only when the live week is old', async () => {
  const now = new Date('2026-12-30T08:00:00Z');
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('2026-12-31') })).build, false);
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('2026-12-24') })).build, true);
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('down') })).build, false);
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: async () => { throw new Error('x'); } })).build, false);
});

test('startBuild posts to the hook, retries 5xx and network errors, not 4xx', async () => {
  const calls = [];
  let n = 0;
  await startBuild('https://api.netlify.com/build_hooks/abc', async (url, opts) => {
    calls.push([String(url), opts.method]);
    if (++n === 1) throw new Error('socket hang up');
    return { ok: n > 2, status: 502 };
  }, undefined, [0, 0]);
  assert.equal(calls.length, 3);
  assert.equal(calls[0][1], 'POST');
  assert.match(calls[0][0], /trigger_title=Weekly\+edition/);
  let tries = 0;
  await assert.rejects(startBuild('https://api.netlify.com/build_hooks/x', async () => { tries++; return { ok: false, status: 404 }; }, undefined, [0, 0]), /HTTP 404 \(was the hook deleted/);
  assert.equal(tries, 1);
  await assert.rejects(startBuild('https://api.netlify.com/build_hooks/x', async () => ({ ok: false, status: 503 }), undefined, [0, 0]), /HTTP 503/);
});

test('backup runs never build unconditionally, even at 02:00', async () => {
  const now = new Date('2026-12-30T02:30:00Z');
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('2026-12-31'), first: false })).build, false);
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('2026-12-24'), first: false })).build, true);
  assert.equal((await shouldRebuild({ now, site: 'https://x', fetcher: live('down'), first: false })).build, false);
});

test('a daily backup run catches a week that never updated', async () => {
  const r = await shouldRebuild({ now: new Date('2027-01-01T06:17:00Z'), site: 'https://x', fetcher: live('2026-12-24'), first: false });
  assert.equal(r.build, true);
  assert.match(r.why, /2026-12-24, not 2026-12-31/);
});

test('startBuild refuses something that is not a build hook', async () => {
  await assert.rejects(startBuild('https://example.com/x', async () => ({ ok: true })), /build hook/);
});
