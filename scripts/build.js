import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capPerDay, capTrips, dedupe, dropBadLinks, mergeCanwegoo, mergeFeed, mergeGuide, normalize } from '../src/assemble.js';
import { fetchCanwegoo } from '../src/canwegoo.js';
import { daysOff, loadCalendars } from '../src/calendar.js';
import { editionWindow, isDate, madridToday } from '../src/dates.js';
import { fetchFeed } from '../src/feed.js';
import { Gemini } from '../src/gemini.js';
import { HERO_WIDTHS, makeHero } from '../src/hero.js';
import { fetchGuideEvents, fetchGuideRoundup } from '../src/kidsguide.js';
import { get } from '../src/net.js';
import { renderSite } from '../src/render.js';
import { readCalendar, research, translate } from '../src/research.js';
import { fetchWeather } from '../src/weather.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EDITION_VERSION = 2; // 2 added Portuguese, so older editions can't be reused
const log = (line) => console.log(line);

// Kept between Netlify builds by plugins/keep-edition. Unlike the live site,
// it can still be read when the site is password-protected.
const KEPT = join(ROOT, '.cache/edition');

const usable = (e) => (e?.version === EDITION_VERSION && !e.sample ? e : null);

/** The last edition, so a code-only deploy doesn't pay for new research. */
async function loadPrevious(site) {
  if (!site) return null;
  try {
    const kept = usable(JSON.parse(await readFile(join(KEPT, 'edition.json'), 'utf8')));
    if (kept) return kept;
  } catch { /* nothing kept yet: try the live site */ }
  try {
    const res = await get(`${site}/edition.json`, { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) { log(`No earlier edition to build on (HTTP ${res.status})`); return null; }
    return usable(await res.json());
  } catch (err) { log(`No earlier edition to build on (${err.message})`); return null; }
}

async function reuseHero(site, hero) {
  const files = new Map();
  for (const w of HERO_WIDTHS) for (const ext of ['avif', 'jpg']) {
    const name = `${hero.name}-${w}.${ext}`;
    const kept = await readFile(join(KEPT, name)).catch(() => null);
    if (kept) { files.set(name, kept); continue; }
    const res = await get(`${site}/img/${name}`);
    if (!res.ok) throw new Error(`live hero image missing (HTTP ${res.status})`);
    files.set(name, Buffer.from(await res.arrayBuffer()));
  }
  return files;
}

async function keepEdition(edition, images) {
  await rm(KEPT, { recursive: true, force: true });
  await mkdir(KEPT, { recursive: true });
  await writeFile(join(KEPT, 'edition.json'), JSON.stringify(edition));
  for (const [name, data] of images) await writeFile(join(KEPT, name), data);
}

export async function createEdition({ gemini, window, previous, log, fetcher }) {
  const calendars = await loadCalendars({ previous: previous?.calendar, readWithGemini: readCalendar(gemini), log });
  const days = daysOff(window, calendars);
  const dates = days.map((d) => d.date);
  log(`Days: ${days.map((d) => d.date + (d.holiday ? ` (${d.holiday.en})` : '')).join(', ')}`);

  const [weather, feed, guide, roundup, canwegoo] = await Promise.all([
    fetchWeather(dates).catch((err) => { log(`WARNING weather: ${err.message}`); return {}; }),
    fetchFeed(dates).catch((err) => { log(`WARNING events feed: ${err.message}`); return []; }),
    fetchGuideEvents(dates).catch((err) => { log(`WARNING Madrid with Kids calendar: ${err.message}`); return []; }),
    fetchGuideRoundup(dates).catch((err) => { log(`WARNING Madrid with Kids roundup: ${err.message}`); return null; }),
    fetchCanwegoo(dates).catch((err) => { log(`WARNING Canwegoo: ${err.message}`); return []; }),
  ]);
  for (const d of days) d.weather = weather[d.date] ?? null;
  log(`Feed: ${feed.length} events on these days. Madrid with Kids: ${guide.length} events${roundup ? `, roundup "${roundup.title}"` : ', no recent roundup'}. Canwegoo: ${canwegoo.length} candidates`);

  const heroJob = makeHero({ gemini, days, log });
  heroJob.catch(() => {}); // reported when awaited below
  const found = await research({ gemini, days, feed, guide, roundup, canwegoo, log });

  const tasks = ['canwegoo', 'roundup', 'listings', 'kids', 'music', 'culture'];
  if (tasks.every((t) => found[t] == null)) throw new Error('every event search failed');
  const items = (source) => (found[source] || []).map((r) => normalize(r, source, dates)).filter((i) => i.title);
  // A dated trip whose dates all fall outside this edition is not an anytime trip.
  const trips = (source) => (found[source] || []).flatMap((r) => {
    const item = normalize(r, source, dates);
    if (r?.sessions?.length && !item.sessions.length) { log(`  dropped "${item.title}": not on these dates`); return []; }
    return item.title ? [item] : [];
  });
  const searched = tasks.filter((t) => t !== 'canwegoo').flatMap(items).filter((i) => i.sessions.length && i.fit > 1);
  const [checked, around, getaways] = await Promise.all([
    dropBadLinks(searched, log, fetcher),
    dropBadLinks(trips('around'), log, fetcher),
    dropBadLinks(trips('getaways'), log, fetcher),
  ]);
  // Earlier lists win when duplicates merge: Madrid with Kids, the city feed, Canwegoo, then the weekly picks and searches.
  // Canwegoo links are its own plan pages, built from its ids, so they skip the link check.
  const listed = mergeCanwegoo(canwegoo, found.canwegoo, dates).filter((i) => i.fit > 1);
  const events = capPerDay(dedupe([...mergeGuide(guide, found.guide, dates), ...mergeFeed(feed, found.feed, dates), ...listed, ...checked]), dates, log);

  // Trips don't expire the way events do, so last week's undated ones can fill a gap.
  const orPrevious = (list, key) => {
    if (list.length) return capTrips(dedupe(list));
    const old = (previous?.[key] || []).filter((i) => !i.sessions.length);
    log(`WARNING no new "${key}" suggestions; reusing ${old.length} from the last edition`);
    return old;
  };
  const edition = {
    version: EDITION_VERSION, window, days, events,
    around: orPrevious(around, 'around'), getaways: orPrevious(getaways, 'getaways'),
    calendar: calendars[0], generatedAt: new Date().toISOString(),
  };

  const bare = days.filter((d) => !events.some((i) => i.sessions.some((s) => s.date === d.date)));
  if (bare.length > days.length / 2) throw new Error(`no events found for ${bare.map((d) => d.date).join(', ')}`);
  if (bare.length) log(`WARNING no events found for ${bare.map((d) => d.date).join(', ')}`);

  const all = [...edition.events, ...edition.around, ...edition.getaways];
  all.forEach((item, i) => { item.id = `i${i + 1}`; });
  const fresh = all.filter((i) => !i.text);
  const untranslated = await translate({ gemini, items: fresh, log });
  if (fresh.length && untranslated > fresh.length / 2) throw new Error('most of the translation failed');

  const { hero, files } = await heroJob;
  edition.hero = hero;
  return { edition, images: files };
}

export async function writeSite(dist, edition, images) {
  const css = await readFile(join(ROOT, 'src/styles.css'), 'utf8');
  const js = await readFile(join(ROOT, 'src/client.js'), 'utf8');
  const files = renderSite(edition, { css, js });
  for (const [name, data] of images) files.set(`img/${name}`, data);
  await rm(dist, { recursive: true, force: true });
  for (const [name, data] of files) {
    await mkdir(dirname(join(dist, name)), { recursive: true });
    await writeFile(join(dist, name), data);
  }
  await mkdir(join(dist, 'fonts'), { recursive: true });
  for (const [family, axis] of [['sofia-sans', 'wght'], ['noto-serif-display', 'wdth']]) { // the "wdth" file also has every weight
    for (const subset of ['latin', 'cyrillic']) {
      await cp(
        join(ROOT, `node_modules/@fontsource-variable/${family}/files/${family}-${subset}-${axis}-normal.woff2`),
        join(dist, `fonts/${family}-${subset}.woff2`),
      );
    }
  }
  log(`Wrote ${files.size} files to ${dist}`);
}

async function main() {
  const dist = join(ROOT, 'dist');
  if (process.argv.includes('--sample')) {
    const edition = JSON.parse(await readFile(join(ROOT, 'fixtures/sample.json'), 'utf8'));
    const { hero, files } = await makeHero({ gemini: null, days: edition.days, log });
    return writeSite(dist, { ...edition, hero }, files);
  }

  const today = isDate(process.env.EDITION_DATE) ? process.env.EDITION_DATE : madridToday();
  const window = editionWindow(today);
  const site = process.env.NETLIFY ? process.env.URL : null;
  const previous = await loadPrevious(site);
  // Netlify sets INCOMING_HOOK_BODY only when a build hook (our weekly schedule) started the build.
  const refresh = process.env.INCOMING_HOOK_BODY !== undefined || process.env.FORCE_REFRESH === '1';
  log(`Edition ${window[0]} to ${window.at(-1)}${refresh ? ', full refresh' : ''}`);

  if (!refresh && previous?.window[0] === window[0]) {
    try {
      const images = await reuseHero(site, previous.hero);
      log('This edition is already live: reusing its content. Set FORCE_REFRESH=1 to research again.');
      await writeSite(dist, previous, images);
      return await keepEdition(previous, images);
    } catch (err) { log(`Could not reuse the live edition: ${err.message}`); }
  }

  const gemini = new Gemini({ log });
  const { edition, images } = await createEdition({ gemini, window, previous, log });
  await writeSite(dist, edition, images);
  if (site) await keepEdition(edition, images);
  log(`Events: ${edition.events.length}. Around the city: ${edition.around.length}. Getaways: ${edition.getaways.length}.`);
  log(`Gemini tokens: ${gemini.usage.input} in, ${gemini.usage.output} out.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`\nBuild stopped: ${err.message}\nThe site that is already live stays up.`);
    process.exit(1);
  });
}
