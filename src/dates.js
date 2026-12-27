import { TIMEZONE } from './config.js';

// Calendar dates are plain "YYYY-MM-DD" strings; arithmetic happens in UTC so
// neither the build machine's timezone nor daylight saving can shift a day.

export const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** 0 = Sunday … 6 = Saturday */
export const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

export const madridToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/**
 * An edition covers Thursday to Wednesday. On Wednesday it is the one starting
 * tomorrow; on any other day it is the one already under way.
 */
export function editionWindow(today) {
  let start = addDays(today, 1);
  while (weekday(start) !== 4) start = addDays(start, -1);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const isDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Madrid wall-clock time to a UTC Date. */
export function madridToUtc(date, time) {
  const guess = new Date(`${date}T${time}:00Z`);
  const offset = (d) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: TIMEZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric',
      }).formatToParts(d).map((p) => [p.type, p.value]),
    );
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - d.getTime();
  };
  const first = new Date(guess.getTime() - offset(guess));
  return new Date(guess.getTime() - offset(first));
}

/** Plans with a start but no end are assumed to last this long, here and in the .ics files. */
export const DEFAULT_MINUTES = 90;

/**
 * When a session is over, as a UTC Date. An end earlier than the start runs past
 * midnight; a session without a time lasts until the day is over.
 */
export function sessionEnd(s) {
  if (!s.start) return madridToUtc(addDays(s.date, 1), '00:00');
  if (s.end) return madridToUtc(s.end > s.start ? s.date : addDays(s.date, 1), s.end);
  return new Date(madridToUtc(s.date, s.start).getTime() + DEFAULT_MINUTES * 60_000);
}
