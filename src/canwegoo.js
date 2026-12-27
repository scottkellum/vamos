import { CANWEGOO, COORDS } from './config.js';
import { get } from './net.js';

// Canwegoo lists children's plans across the Comunidad de Madrid. Its search page
// loads every listing from one public JSON file; we read that file the same way,
// keep what is on during the edition and suits a 3- and a 6-year-old near
// Chamberí, and let Gemini read each plan's free-text schedule.

const MAX_KM = 10;
const MAX_CANDIDATES = 120;
const clean = (s, max = 300) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Straight-line distance in km. */
function km(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const planUrl = (id) => new URL(`/madrid/plan/${encodeURIComponent(id)}/`, CANWEGOO).href;

/** Listings on during these dates that suit the children, nearest first. */
export function parseCanwegoo(data, dates) {
  if (!Array.isArray(data?.eventos)) throw new Error('unexpected reply from Canwegoo');
  const [first, last] = [dates[0], dates.at(-1)];
  return data.eventos
    .filter((e) => e?.id && e.n && e.ini && e.ini <= last && (e.fin || e.ini) >= first)
    .filter((e) => (e.e1 || 0) <= 6 && (e.e2 || 99) >= 3) // ages: the 3- or the 6-year-old can go
    .filter((e) => e.es !== 'agotado' && !(e.c || []).some((c) => c.startsWith('campamento'))) // sold out; day camps
    .map((e) => ({ e, km: Number.isFinite(e.la) && Number.isFinite(e.lo) ? km(COORDS, { latitude: e.la, longitude: e.lo }) : null }))
    .filter(({ e, km: d }) => (d == null ? e.mun === 'Madrid' : d <= MAX_KM))
    .sort((a, b) => (a.km ?? MAX_KM) - (b.km ?? MAX_KM))
    .slice(0, MAX_CANDIDATES)
    .map(({ e, km: d }, i) => ({
      id: `cwg${i}`,
      source: 'canwegoo',
      title: clean(e.n, 160),
      url: planUrl(e.id),
      venue: clean(e.rec, 120),
      address: clean([e.dir, e.mun && !(e.dir || '').includes(e.mun) ? e.mun : ''].filter(Boolean).join(', '), 160),
      area: clean(e.dis || e.mun, 80),
      km: d == null ? null : Math.round(d * 10) / 10,
      category: (e.c || []).join(', '),
      description: clean(e.d, 300),
      from: e.ini,
      to: e.fin || e.ini,
      schedule: clean(e.dh, 300),
      ages: `${e.e1 || 0}–${e.e2 || 12}`,
      duration: clean(e.du, 40),
      price: clean(e.p, 160),
      free: e.g === 'si',
      booking: e.x?.r === 'inscripcion' ? 'sign-up required' : e.x?.r === 'entrada' ? 'tickets' : '',
      fewLeft: e.es === 'pocas',
    }));
}

/** The data file's address is in the search page, versioned; fall back to the plain name. */
async function dataUrl() {
  const fallback = new URL('/core-madrid.json', CANWEGOO).href;
  try {
    const res = await get(CANWEGOO, { tries: 2 });
    if (!res.ok) return fallback;
    const href = (await res.text()).match(/["'](\/core-madrid\.json[^"']*)["']/)?.[1];
    return href ? new URL(href, CANWEGOO).href : fallback;
  } catch { return fallback; }
}

export async function fetchCanwegoo(dates) {
  const url = await dataUrl();
  const res = await get(url, { headers: { accept: 'application/json' }, timeout: 45_000 });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return parseCanwegoo(await res.json(), dates);
}
