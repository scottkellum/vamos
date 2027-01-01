import { editionWindow, madridToday } from './dates.js';

/** Hours (UTC, Wednesdays) the schedule runs. The first always rebuilds; the rest are retries. */
export const RUN_HOURS = [2, 8, 14];
export const CRON = `0 ${RUN_HOURS.join(',')} * * 3`;

/** The edition the live site shows, or null if it can't be read (first deploy, password, outage). */
async function liveEdition(site, fetcher) {
  if (!site) return null;
  try {
    const res = await fetcher(`${site}/edition.json`, {
      headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return (await res.json())?.window?.[0] ?? null;
  } catch { return null; }
}

/**
 * Decides whether this run should start a build. The Netlify run at 02:00
 * always does: that is the weekly edition. Every other run (Netlify's retries,
 * the GitHub backup) only builds if the live site still shows an older week, so
 * a missed or failed build is fixed without paying twice for a good one. If the
 * live edition can't be read, those runs stay quiet.
 */
export async function shouldRebuild({ now = new Date(), site, fetcher = fetch, first = now.getUTCHours() < RUN_HOURS[1] }) {
  const due = editionWindow(madridToday(now))[0];
  if (first) return { build: true, why: `weekly edition from ${due}` };
  const live = await liveEdition(site, fetcher);
  if (live === due) return { build: false, why: `the ${due} edition is already live` };
  if (live === null) return { build: false, why: 'the live edition could not be read, so this retry is skipped' };
  return { build: true, why: `retry: the live site still shows ${live}, not ${due}` };
}

/**
 * POSTs to the build hook. Network errors and 5xx answers are retried after a
 * pause (the whole thing stays well within a scheduled function's 30 seconds);
 * a 4xx answer, such as a deleted hook, fails at once.
 */
export async function startBuild(hook, fetcher = fetch, title = 'Weekly edition', pauses = [2_000, 5_000]) {
  if (!/^https:\/\/api\.netlify\.com\/build_hooks\/\w+/.test(hook)) throw new Error('BUILD_HOOK_URL does not look like a Netlify build hook (https://api.netlify.com/build_hooks/…)');
  const url = new URL(hook);
  url.searchParams.set('trigger_title', title);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetcher(url, { method: 'POST', body: 'weekly', signal: AbortSignal.timeout(8_000) });
    } catch (err) {
      if (attempt >= pauses.length) throw new Error(`Could not start the weekly build: ${err.message}`);
      await new Promise((r) => setTimeout(r, pauses[attempt]));
      continue;
    }
    if (res.ok) return;
    if (res.status < 500 || attempt >= pauses.length) throw new Error(`Could not start the weekly build: the build hook answered HTTP ${res.status}${res.status === 404 ? ' (was the hook deleted?)' : ''}`);
    await new Promise((r) => setTimeout(r, pauses[attempt]));
  }
}
