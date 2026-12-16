import { createHash } from 'node:crypto';
import { addDays, madridToUtc } from './dates.js';

const escape = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** RFC 5545 limits lines to 75 bytes; Cyrillic letters take two, so count bytes and never split one. */
export function fold(line) {
  const out = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > (out.length ? 74 : 75)) { out.push(current); current = ''; size = 0; }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join('\r\n ');
}

const utc = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = (iso) => iso.replace(/-/g, '');

export const icsName = (item, session, lang) => {
  const slug = item.title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'event';
  const hash = createHash('sha1').update(`${item.title}|${item.venue}|${session.date}|${session.start}`).digest('hex').slice(0, 8);
  return `${slug}-${session.date}-${hash}-${lang}.ics`;
};

export function ics(item, session, lang, stamp) {
  const t = item.text[lang];
  let when;
  if (session.start) {
    const start = madridToUtc(session.date, session.start);
    const end = session.end
      ? madridToUtc(session.end > session.start ? session.date : addDays(session.date, 1), session.end)
      : new Date(start.getTime() + 90 * 60_000);
    when = [`DTSTART:${utc(start)}`, `DTEND:${utc(end)}`];
  } else {
    when = [`DTSTART;VALUE=DATE:${day(session.date)}`, `DTEND;VALUE=DATE:${day(addDays(session.date, 1))}`, 'TRANSP:TRANSPARENT'];
  }
  const uid = createHash('sha1').update(`${item.title}|${item.venue}|${session.date}|${session.start}`).digest('hex').slice(0, 24);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vamos//Weekend digest//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${uid}@vamos`, `DTSTAMP:${utc(new Date(stamp))}`, ...when,
    `SUMMARY:${escape(t.title)}`,
    ...(item.venue || item.address ? [`LOCATION:${escape([item.venue, item.address].filter(Boolean).join(', '))}`] : []),
    `DESCRIPTION:${escape([t.summary, t.travel, item.url].filter(Boolean).join('\n'))}`,
    ...(item.url ? [`URL:${item.url}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
