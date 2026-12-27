import { MAX_EVENTS_PER_DAY, MAX_TRIPS } from './config.js';
import { isDate, isTime } from './dates.js';
import { get, mapLimit } from './net.js';

const text = (s, max = 300) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const plain = (s, max) => text(s, max).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function webUrl(s) {
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /^[\d.:[\]]+$/.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}

function price(p) {
  if (p?.kind === 'free') return { kind: 'free' };
  const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 5000;
  if (p?.kind !== 'paid' || (!ok(p.min) && !ok(p.max))) return { kind: 'unknown' };
  const [a, b] = [ok(p.min) ? p.min : p.max, ok(p.max) ? p.max : p.min].map(Math.round).sort((x, y) => x - y);
  return { kind: 'paid', min: a, max: b };
}

export const bySession = (a, b) => (a.date + (a.start || '99')).localeCompare(b.date + (b.start || '99'));

function sessions(list, dates) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((s) => isDate(s?.date) && dates.includes(s.date))
    .map((s) => ({ date: s.date, start: isTime(s.start) ? s.start : null, end: isTime(s.start) && isTime(s.end) && s.end !== s.start ? s.end : null }))
    .filter((s) => { const k = `${s.date}${s.start}`; return !seen.has(k) && seen.add(k); })
    .sort(bySession);
}

/** Turn whatever the model returned into a shape the page can trust. */
export function normalize(raw, source, dates) {
  const item = {
    source,
    title: text(raw?.title, 160),
    url: webUrl(raw?.url),
    summary: text(raw?.summary),
    venue: text(raw?.venue, 120),
    address: text(raw?.address, 160),
    sessions: sessions(raw?.sessions, dates),
    price: price(raw?.price),
    fit: Math.min(5, Math.max(1, Math.round(raw?.fit) || 3)),
  };
  if (source === 'around' || source === 'getaways') {
    item.travel = text(raw?.travel, 200);
    item.minutes = Number.isInteger(raw?.minutes) && raw.minutes > 0 && raw.minutes < 400 ? raw.minutes : null;
  }
  return item;
}

/** Sources whose dates and times are exact: they skip link checks and the daily cap. */
export const TRUSTED = new Set(['guide', 'feed']);

/** Madrid with Kids calendar facts win; Gemini adds the summary, family price and fit. */
export function mergeGuide(guide, enriched, dates) {
  const byId = new Map((enriched || []).map((e) => [e?.id, e]));
  return guide.map((g) => {
    const e = byId.get(g.id) ? normalize(byId.get(g.id), 'guide', dates) : null;
    // Without Gemini's estimate, four full-price tickets is the honest upper bound.
    const fallback = g.ticket?.free ? { kind: 'free' } : g.ticket ? price({ kind: 'paid', min: g.ticket.min * 4, max: g.ticket.max * 4 }) : { kind: 'unknown' };
    return {
      source: 'guide', timed: g.sessions.some((s) => s.start), title: g.title, url: webUrl(g.url),
      summary: e?.summary || text(g.description.split(/(?<=\.)\s/)[0], 200),
      venue: g.venue, address: g.address, sessions: g.sessions,
      price: g.ticket?.free ? { kind: 'free' } : e && e.price.kind !== 'unknown' ? e.price : fallback,
      fit: Math.max(e?.fit ?? 4, 3),
    };
  });
}

/**
 * Canwegoo plans Gemini picked and placed on dates. The listing's name, venue and
 * link win; sessions must fall within the listing's own run.
 */
export function mergeCanwegoo(listings, enriched, dates) {
  const byId = new Map(listings.map((l) => [l.id, l]));
  return (enriched || []).flatMap((raw) => {
    const l = byId.get(raw?.id);
    if (!l) return [];
    const e = normalize(raw, 'canwegoo', dates);
    const on = e.sessions.filter((s) => s.date >= l.from && s.date <= l.to);
    if (!on.length) return [];
    return [{
      source: 'canwegoo', title: l.title, url: webUrl(l.url), summary: e.summary || text(l.description.split(/(?<=\.)\s/)[0], 200),
      venue: l.venue || e.venue, address: l.address || e.address, sessions: on,
      price: l.free ? { kind: 'free' } : e.price, fit: e.fit,
    }];
  });
}

/** Feed facts win; Gemini only fills the gaps. */
export function mergeFeed(feed, enriched, dates) {
  const byId = new Map((enriched || []).map((e) => [e?.id, e]));
  return feed.map((f) => {
    const raw = byId.get(f.id);
    const e = raw ? normalize(raw, 'feed', dates) : null;
    const given = f.sessions.map((s) => s.date);
    const found = e?.sessions.filter((s) => given.includes(s.date)) ?? [];
    // A one-day event always keeps its day. For longer runs Gemini may drop days the venue is closed.
    const list = f.sessions[0].start || !found.length ? f.sessions : found;
    return {
      source: 'feed', timed: Boolean(f.sessions[0].start), title: f.title, url: webUrl(f.url), summary: e?.summary || '',
      venue: f.venue || e?.venue || f.district || '', address: f.address || e?.address || '',
      sessions: list, price: e?.price ?? { kind: 'unknown' }, fit: e?.fit ?? 3,
    };
  });
}

const STOP = new Set('the and for with from los las del por con una para madrid show exposicion exhibition concierto concert taller workshop navidad christmas'.split(' '));
const words = (s) => new Set(plain(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
const overlap = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / Math.min(a.size, b.size);
};

// "Centro Cultural" and "(Chamberí)" say nothing about which venue it is.
const GENERIC = new Set('centro cultural municipal biblioteca publica teatro museo auditorio sala parroquia'.split(' '));
const venueWords = (s) => new Set([...words((s || '').replace(/\([^)]*\)/g, ' '))].filter((w) => !GENERIC.has(w)));
function sameVenue(a, b) {
  const [x, y] = [venueWords(a), venueWords(b)];
  return x.size && y.size ? overlap(x, y) > 0.5 : plain(a) === plain(b);
}

export function sameEvent(a, b) {
  const shareDay = !a.sessions.length || !b.sessions.length || a.sessions.some((s) => b.sessions.some((t) => t.date === s.date));
  if (!shareDay) return false;
  if (plain(a.title) === plain(b.title)) return !a.venue || !b.venue || sameVenue(a.venue, b.venue);
  const titles = overlap(words(a.title), words(b.title));
  if (a.url && a.url === b.url) return titles >= 0.5;
  return titles >= 0.75 && sameVenue(a.venue, b.venue);
}

/** Earlier items win, so pass them in order of trust. */
export function dedupe(items) {
  const kept = [];
  for (const item of items) {
    const twin = kept.find((k) => sameEvent(k, item));
    if (!twin) { kept.push(item); continue; }
    if (!twin.summary) twin.summary = item.summary;
    if (!twin.venue) Object.assign(twin, { venue: item.venue, address: item.address });
    if (twin.price.kind === 'unknown') twin.price = item.price;
    twin.fit = Math.max(twin.fit, item.fit);
    for (const s of twin.sessions) {
      if (s.start) continue;
      const better = item.sessions.find((t) => t.date === s.date && t.start);
      if (better) Object.assign(s, better);
    }
    // Keep further performances too, except where the feed already settled the dates or times.
    const has = (date) => twin.sessions.some((s) => s.date === date);
    const extra = item.sessions.filter((t) => !twin.sessions.some((s) => s.date === t.date && s.start === t.start) &&
      (t.start || !has(t.date)) && (!TRUSTED.has(twin.source) || (has(t.date) && !twin.timed)));
    twin.sessions = [...twin.sessions, ...extra].sort(bySession);
  }
  return kept;
}

/** Does the page a link leads to actually exist and talk about this item? */
export async function checkLink(item, fetcher = get) {
  let res;
  try {
    res = await fetcher(item.url, { timeout: 10_000, tries: 1, headers: { accept: 'text/html,*/*' } });
  } catch (err) {
    const code = err?.cause?.code || '';
    return { ok: !['ENOTFOUND', 'ERR_INVALID_URL', 'ECONNREFUSED'].includes(code), note: code || err.message };
  }
  if (res.status === 404 || res.status === 410) return { ok: false, note: `HTTP ${res.status}` };
  // Search results can carry Google redirect links; store the real destination.
  const url = webUrl(res.url) && new URL(item.url).hostname.endsWith('vertexaisearch.cloud.google.com') ? res.url : item.url;
  if (!res.ok || !/html/i.test(res.headers.get('content-type') || 'html')) return { ok: true, url }; // blocked to bots, or a PDF
  const depth = (u) => new URL(u).pathname.split('/').filter((s) => s && !/^(es|en|ru|pt)$/.test(s)).length;
  if (res.url && url === item.url && depth(item.url) > 1 && depth(res.url) === 0) return { ok: false, note: 'redirects to the home page' };
  const body = plain((await res.text()).slice(0, 2_000_000).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '), Infinity);
  return { ok: true, url, body };
}

export const mentions = (body, item) => {
  const wanted = [...words(item.title), ...words(item.venue)];
  return !wanted.length || wanted.some((w) => body.includes(w));
};

/** Links from trusted sources are kept as they are: the feed's site blocks automated visits. */
export async function dropBadLinks(items, log, fetcher = get) {
  const verdicts = await mapLimit(items, 8, async (item) => {
    if (TRUSTED.has(item.source)) return true;
    if (!item.url) { log(`  dropped "${item.title}": no link`); return false; }
    const r = await checkLink(item, fetcher);
    if (r.ok && r.body && r.body.length > 600 && !mentions(r.body, item)) { r.ok = false; r.note = 'page does not mention it'; }
    if (!r.ok) { log(`  dropped "${item.title}": ${r.note} (${item.url})`); return false; }
    if (r.url) item.url = r.url;
    return true;
  });
  return items.filter((_, i) => verdicts[i]);
}

/** Keep each day readable. Trusted events always stay; Madrid with Kids picks come next, then the rest by how well they suit the children. */
export function capPerDay(items, dates, log) {
  const keep = new Set();
  for (const date of dates) {
    const on = items.filter((i) => i.sessions.some((s) => s.date === date));
    const rank = (i) => (TRUSTED.has(i.source) ? 2 : i.source === 'roundup' ? 1 : 0);
    const ranked = [...on].sort((a, b) => rank(b) - rank(a) || b.fit - a.fit);
    const cap = Math.max(MAX_EVENTS_PER_DAY, on.filter((i) => TRUSTED.has(i.source)).length);
    ranked.slice(cap).forEach((i) => { i.sessions = i.sessions.filter((s) => s.date !== date); });
    if (ranked.length > cap) log(`  ${date}: kept ${cap} of ${ranked.length} events`);
    ranked.slice(0, cap).forEach((i) => keep.add(i));
  }
  return items.filter((i) => keep.has(i));
}

export const capTrips = (items) => [...items].sort((a, b) => (b.sessions.length > 0) - (a.sessions.length > 0) || b.fit - a.fit).slice(0, MAX_TRIPS);
