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
 * Decides whether this run should start a build. 02:00 always does: that is
 * the weekly edition. Later runs only retry if the live site still shows an
 * older week, so a failed build is fixed the same day without paying twice
 * for a good one. If the live edition can't be read, retries stay quiet.
 */
export async function shouldRebuild({ now = new Date(), site, fetcher = fetch }) {
  const due = editionWindow(madridToday(now))[0];
  if (now.getUTCHours() < RUN_HOURS[1]) return { build: true, why: `weekly edition from ${due}` };
  const live = await liveEdition(site, fetcher);
  if (live === due) return { build: false, why: `the ${due} edition is already live` };
  if (live === null) return { build: false, why: 'the live edition could not be read, so this retry is skipped' };
  return { build: true, why: `retry: the live site still shows ${live}, not ${due}` };
}

/** POSTs to the build hook, with three tries. */
export async function startBuild(hook, fetcher = fetch, title = 'Weekly edition') {
  const url = new URL(hook);
  url.searchParams.set('trigger_title', title);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetcher(url, { method: 'POST', body: 'weekly', signal: AbortSignal.timeout(8_000) });
      if (!res.ok) throw new Error(`build hook answered HTTP ${res.status}`);
      return;
    } catch (err) {
      if (attempt === 3) throw new Error(`Could not start the weekly build: ${err.message}`);
    }
  }
}
