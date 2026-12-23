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

test('startBuild posts to the hook and retries', async () => {
  const calls = [];
  let n = 0;
  await startBuild('https://api.netlify.com/build_hooks/abc', async (url, opts) => {
    calls.push([String(url), opts.method]);
    return { ok: ++n > 1, status: 500 };
  });
  assert.equal(calls.length, 2);
  assert.match(calls[0][0], /trigger_title=Weekly\+edition/);
  await assert.rejects(startBuild('https://h/x', async () => ({ ok: false, status: 404 })), /HTTP 404/);
});
