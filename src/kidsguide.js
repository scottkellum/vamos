import { parse } from 'node-html-parser';
import { bySession } from './assemble.js';
import { KIDS_GUIDE } from './config.js';
import { addDays } from './dates.js';
import { get } from './net.js';

// Madrid with Kids publishes its events calendar through a public WordPress API,
// so its titles, times, venues and ticket prices come in exactly as written.

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
const plainText = (html) => clean(parse(`<div>${html || ''}</div>`).textContent);

async function json(url) {
  const res = await get(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

/** Per-ticket price as written on the site: free, a range of numbers, or unknown. */
export function ticketPrice(event) {
  const values = (event.cost_details?.values || []).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  if (/\b(free|gratis|gratuito)\b/i.test(event.cost || '') || (values.length && Math.max(...values) === 0)) return { free: true };
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

/** Each occurrence is its own entry in the API; one show on several days becomes one item with several sessions. */
export function parseGuideEvents(events, dates) {
  if (!Array.isArray(events)) throw new Error('unexpected reply from the Madrid with Kids calendar');
  const byShow = new Map();
  for (const e of events) {
    const title = plainText(e?.title);
    const [startDay, startTime] = String(e?.start_date || '').split(' ');
    const [endDay, endTime] = String(e?.end_date || '').split(' ');
    if (!title || !startDay || !endDay) continue;
    const on = dates.filter((d) => d >= startDay && d <= endDay);
    if (!on.length) continue;
    // A run over several days with set hours is treated as opening hours on each day.
    const timed = !e.all_day;
    const sessions = on.map((date) => ({
      date,
      start: timed ? startTime.slice(0, 5) : null,
      end: timed && endTime.slice(0, 5) !== startTime.slice(0, 5) ? endTime.slice(0, 5) : null,
    }));
    const venue = clean(e.venue?.venue);
    const key = `${title}|${venue}`.toLowerCase();
    const show = byShow.get(key);
    if (show) {
      for (const s of sessions) if (!show.sessions.some((x) => x.date === s.date && x.start === s.start)) show.sessions.push(s);
      show.sessions.sort(bySession);
      continue;
    }
    byShow.set(key, {
      id: `guide${byShow.size + 1}`,
      source: 'guide',
      title,
      url: e.url,
      venue,
      address: [clean(e.venue?.address), clean(e.venue?.city)].filter(Boolean).join(', '),
      description: plainText(e.description).slice(0, 500),
      category: (e.categories || []).map((c) => clean(c?.name)).filter(Boolean).join(', '),
      ticket: ticketPrice(e),
      sessions: sessions.sort(bySession),
    });
  }
  return [...byShow.values()];
}

export async function fetchGuideEvents(dates) {
  const events = [];
  for (let page = 1; page <= 5; page++) {
    const params = new URLSearchParams({ start_date: dates[0], end_date: `${dates.at(-1)} 23:59:59`, per_page: '50', page: String(page) });
    const reply = await json(`${KIDS_GUIDE}wp-json/tribe/events/v1/events?${params}`);
    if (!Array.isArray(reply?.events)) throw new Error('unexpected reply from the Madrid with Kids calendar');
    events.push(...reply.events);
    if (page >= (reply.total_pages || 1)) break;
  }
  return parseGuideEvents(events, dates);
}

/** The newest weekly "Things to do" roundup, if one came out in the fortnight before the edition. */
export async function fetchGuideRoundup(dates) {
  const fields = 'link,title,date,content';
  const posts = await json(`${KIDS_GUIDE}wp-json/wp/v2/posts?per_page=5&_fields=${fields}`);
  if (!Array.isArray(posts)) throw new Error('unexpected reply from the Madrid with Kids posts');
  const since = addDays(dates[0], -14);
  const post = posts.find((p) => /things to do/i.test(p?.title?.rendered || '') && String(p.date).slice(0, 10) >= since);
  return post ? { url: post.link, title: plainText(post.title.rendered), html: post.content?.rendered || '' } : null;
}
