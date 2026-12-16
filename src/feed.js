import { parse } from 'node-html-parser';
import { bySession } from './assemble.js';
import { FEED_URL, SKIP_SENIOR_ACTIVITIES } from './config.js';
import { getText } from './net.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "Del lunes 14 de diciembre de 2026 al jueves 17 de …" or a single day, optionally "a las 18:00 horas". */
export function parseSpanishDates(text) {
  const found = [...text.toLowerCase().matchAll(/(\d{1,2}) de ([a-z]+) de (\d{4})/g)]
    .map(([, d, m, y]) => [y, String(MONTHS.indexOf(m) + 1).padStart(2, '0'), d.padStart(2, '0')].join('-'))
    .filter((d) => !d.includes('-00-'));
  if (!found.length) return null;
  const time = text.match(/a las (\d{1,2}):(\d{2})/);
  return { from: found[0], to: found.at(-1), time: time ? `${time[1].padStart(2, '0')}:${time[2]}` : null };
}

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

export function parseFeed(html, dates) {
  const seen = new Map();
  let readable = 0;
  const events = [];
  for (const el of parse(html).querySelectorAll('article.event')) {
    const a = el.querySelector('h3 a');
    const when = parseSpanishDates(clean(el.querySelector('.event-date')?.textContent));
    if (!a || !when) continue; // undated entries are programme landing pages, not events
    readable++;
    const on = dates.filter((d) => d >= when.from && d <= when.to);
    if (!on.length) continue;

    const loc = el.querySelector('.event-location');
    const address = clean(loc?.querySelector('.address')?.textContent);
    loc?.querySelector('.address')?.remove();
    const venue = clean(loc?.textContent).replace(/\.\s+[A-ZÁÉÍÓÚÑ -]+$/, '');
    const title = clean(a.textContent);
    if (SKIP_SENIOR_ACTIVITIES && /\bmayores\b(?!\s+de\s+1?\d\b)/i.test(`${title} ${venue}`)) continue;

    const key = `${title}|${venue}|${on.join()}`.toLowerCase();
    const sessions = on.map((date) => ({ date, start: when.time, end: null }));
    const twin = seen.get(key);
    if (twin) { // listed again: a second performance, or a plain repeat
      if (when.time && !twin.sessions.some((s) => s.start === when.time)) {
        twin.sessions = [...twin.sessions.filter((s) => s.start), ...sessions].sort(bySession);
      }
      continue;
    }
    const event = {
      id: `feed${events.length + 1}`,
      source: 'feed',
      title, venue, address,
      // Some entries name no venue; their district tag is the next best place to point a map at.
      district: el.querySelectorAll('.tag').some((t) => /chamber[ií]/i.test(t.textContent)) ? 'Chamberí' : '',
      url: a.getAttribute('href'),
      runs: when.from === when.to ? null : { from: when.from, to: when.to },
      sessions,
    };
    seen.set(key, event);
    events.push(event);
  }
  if (!readable) throw new Error('no readable events on the page; its layout may have changed');
  return events;
}

export const fetchFeed = async (dates) => parseFeed(await getText(FEED_URL), dates);
