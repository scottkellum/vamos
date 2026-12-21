import { readFile } from 'node:fs/promises';
import { parse } from 'node-html-parser';
import { LANGS, SCHOOL_CALENDAR_URL } from './config.js';
import { isDate, weekday } from './dates.js';
import { getText } from './net.js';

// Fixed public holidays in Madrid: the safety net for any year, and the source
// of the two city holidays, which the regional school calendar leaves out.
const FIXED = {
  '01-01': ['Año Nuevo', 'New Year’s Day', 'Новый год', 'Ano Novo'],
  '01-06': ['Día de Reyes', 'Three Kings’ Day', 'День волхвов', 'Dia de Reis'],
  '05-01': ['Día del Trabajo', 'Labour Day', 'День труда', 'Dia do Trabalhador'],
  '05-02': ['Fiesta de la Comunidad', 'Community of Madrid Day', 'День региона Мадрид', 'Dia da Comunidade de Madrid'],
  '05-15': ['San Isidro', 'San Isidro', 'День святого Исидора', 'Santo Isidro'],
  '08-15': ['La Asunción', 'Assumption Day', 'Успение Богородицы', 'Assunção de Nossa Senhora'],
  '10-12': ['Fiesta Nacional', 'National Day', 'Национальный день Испании', 'Dia Nacional de Espanha'],
  '11-01': ['Todos los Santos', 'All Saints’ Day', 'День всех святых', 'Dia de Todos os Santos'],
  '11-09': ['La Almudena', 'La Almudena', 'День Альмудены', 'Nossa Senhora de Almudena'],
  '12-06': ['Día de la Constitución', 'Constitution Day', 'День конституции', 'Dia da Constituição'],
  '12-08': ['La Inmaculada', 'Immaculate Conception', 'Непорочное зачатие', 'Imaculada Conceição'],
  '12-25': ['Navidad', 'Christmas Day', 'Рождество', 'Natal'],
};
const SUMMER = { es: 'Vacaciones de verano', en: 'Summer holidays', ru: 'Летние каникулы', pt: 'Férias de verão' };
const names = ([es, en, ru, pt]) => ({ es, en, ru, pt });

/** Links to the calendar summary and the legal order on the official page. */
export function findCalendarFiles(html) {
  const links = parse(html).querySelectorAll('a').map((a) => a.getAttribute('href') || '')
    .filter((h) => /\.pdf(\?|$)/i.test(h) && /calendario-escolar/i.test(h))
    .map((h) => new URL(h, SCHOOL_CALENDAR_URL).href);
  const summary = links.find((h) => !/orden|bocm/i.test(h)) ?? links[0] ?? null;
  return { summary, all: [...new Set(links)] };
}

/** Reject a misread calendar rather than tell the family school is closed when it isn't. */
export function validCalendar(c) {
  if (!c || !isDate(c.firstDay) || !isDate(c.lastDay) || !Array.isArray(c.ranges)) return false;
  const year = Number(c.firstDay.slice(0, 4));
  if (c.firstDay.slice(5, 7) !== '09' || c.lastDay < `${year + 1}-06-01` || c.lastDay > `${year + 1}-07-31`) return false;
  const span = (r) => (Date.parse(r.end) - Date.parse(r.start)) / 864e5;
  if (!c.ranges.every((r) => isDate(r.start) && isDate(r.end) && LANGS.every((l) => r.name?.[l]) &&
    r.start >= c.firstDay && r.end <= c.lastDay && span(r) >= 0 && span(r) <= 24)) return false;
  const covers = (d) => c.ranges.some((r) => r.start <= d && d <= r.end);
  return covers(`${year}-12-25`) && covers(`${year + 1}-01-01`) && c.ranges.length >= 4;
}

/** Why there is no school on this date: a name in each language, '' for a plain weekend, or null for a school day. */
export function dayOff(date, calendars) {
  const inCourse = calendars.find((c) => date >= c.firstDay && date <= c.lastDay);
  const range = inCourse?.ranges.find((r) => r.start <= date && date <= r.end);
  const fixed = FIXED[date.slice(5)];
  if (fixed) return names(fixed);
  if (range) return range.name;
  const year = date.slice(0, 4);
  const ended = calendars.some((c) => c.lastDay < date && c.lastDay.startsWith(year));
  const back = calendars.find((c) => c.firstDay.startsWith(year))?.firstDay ?? `${year}-09-05`;
  const month = date.slice(5, 7);
  if ((ended || ['07', '08', '09'].includes(month)) && date < back) return SUMMER;
  return [0, 6].includes(weekday(date)) ? '' : null;
}

/**
 * Days off in the edition's Thursday–Wednesday window. Every day off is kept,
 * even one cut off from the weekend, because no other edition would cover it.
 */
export const daysOff = (window, calendars) =>
  window.flatMap((date) => {
    const reason = dayOff(date, calendars);
    return reason === null ? [] : [{ date, holiday: reason || null }];
  });

/**
 * The committed calendar is used as long as the official page still links to the
 * file it was read from. When a new file appears, Gemini reads it once and the
 * result is carried forward in edition.json.
 */
export async function loadCalendars({ previous, readWithGemini, log }) {
  const committed = JSON.parse(await readFile(new URL('../data/school-calendar.json', import.meta.url)));
  const known = [previous, committed].filter(validCalendar);
  try {
    const files = findCalendarFiles(await getText(SCHOOL_CALENDAR_URL));
    if (!files.summary) throw new Error('no calendar PDF linked on the page');
    const match = known.find((c) => c.file === files.summary);
    if (match) return [match, ...known.filter((c) => c !== match && c.course !== match.course)];
    log(`School calendar: new file published, reading ${files.summary}`);
    const fresh = { ...(await readWithGemini(files.all)), file: files.summary };
    if (!validCalendar(fresh)) throw new Error('the new calendar did not pass the sanity checks');
    return [fresh, ...known.filter((c) => c.firstDay !== fresh.firstDay && c.course !== fresh.course)];
  } catch (err) {
    log(`WARNING school calendar: ${err.message}. Using the last known calendar and fixed public holidays.`);
    return known;
  }
}

