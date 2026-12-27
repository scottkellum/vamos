import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { capPerDay, checkLink, dedupe, mentions, mergeGuide, normalize } from '../src/assemble.js';
import { dayOff, daysOff, findCalendarFiles, validCalendar } from '../src/calendar.js';
import { editionWindow, madridToday, madridToUtc } from '../src/dates.js';
import { parseFeed, parseSpanishDates } from '../src/feed.js';
import { parseJson } from '../src/gemini.js';
import { fold, ics } from '../src/ics.js';
import { parseGuideEvents } from '../src/kidsguide.js';
import { condition, headlineCondition } from '../src/weather.js';

const cal = JSON.parse(readFileSync(new URL('../data/school-calendar.json', import.meta.url)));
const off = (today) => daysOff(editionWindow(today), [cal]).map((d) => d.date);

test('the Wednesday 02:00 UTC run covers the coming Thursday to Wednesday', () => {
  assert.equal(madridToday(new Date('2026-12-16T02:00:00Z')), '2026-12-16');
  assert.deepEqual([editionWindow('2026-12-16')[0], editionWindow('2026-12-16').at(-1)], ['2026-12-17', '2026-12-23']);
});
test('any other day keeps the edition under way', () => {
  for (const d of ['2026-12-17', '2026-12-19', '2026-12-22']) assert.equal(editionWindow(d)[0], '2026-12-17');
});
test('days off: plain weekend, long weekends, full holiday week, summer', () => {
  assert.deepEqual(off('2027-01-13'), ['2027-01-16', '2027-01-17']);
  assert.deepEqual(off('2026-12-02'), ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']);
  assert.deepEqual(off('2026-12-16'), ['2026-12-19', '2026-12-20', '2026-12-23']);
  assert.deepEqual(off('2027-02-10'), ['2027-02-12', '2027-02-13', '2027-02-14', '2027-02-15']);
  assert.equal(off('2026-12-23').length, 7);
  assert.equal(off('2027-07-07').length, 7);
  assert.equal(dayOff('2026-11-09', [cal]).es, 'La Almudena');
  assert.equal(dayOff('2026-12-22', [cal]), null);
  assert.equal(dayOff('2027-06-21', [cal]).en, 'Summer holidays');
});
test('a misread school calendar is rejected', () => {
  assert.ok(validCalendar(cal));
  assert.ok(!validCalendar({ ...cal, ranges: cal.ranges.filter((r) => r.name.en !== 'Christmas holidays') }));
  assert.ok(!validCalendar({ ...cal, ranges: [...cal.ranges, { start: '2027-01-10', end: '2027-05-01', name: cal.ranges[0].name }] }));
  assert.ok(!validCalendar(null));
});
test('calendar links are found on the official page', () => {
  const { summary, all } = findCalendarFiles('<a href="/docs/bocm-131_orden-2034-calendario-escolar.pdf?V=1">x</a><a href="/docs/calendario-escolar_26-27.pdf?V=2">y</a>');
  assert.equal(summary, 'https://www.comunidad.madrid/docs/calendario-escolar_26-27.pdf?V=2');
  assert.equal(all.length, 2);
});

test('Spanish dates', () => {
  assert.deepEqual(parseSpanishDates('Miércoles 27 de enero de 2027 a las 18:00 horas'), { from: '2027-01-27', to: '2027-01-27', time: '18:00' });
  assert.deepEqual(parseSpanishDates('Del lunes 14 de diciembre de 2026 al jueves 17 de diciembre de 2026'), { from: '2026-12-14', to: '2026-12-17', time: null });
  assert.equal(parseSpanishDates('Celebración de carácter permanente'), null);
});
test('the feed keeps events on the chosen days, their links intact, without repeats or senior-centre activities', () => {
  const events = parseFeed(readFileSync(new URL('../fixtures/feed.html', import.meta.url), 'utf8'), ['2026-12-19', '2026-12-20', '2026-12-23']);
  const titles = events.map((e) => e.title);
  assert.ok(titles.includes('Escuela de pequeños artesanos navideños'));
  assert.equal(titles.filter((t) => t === 'Belenes').length, 1);
  assert.ok(!titles.some((t) => /mayores/i.test(t)));
  assert.ok(events.every((e) => e.url.startsWith('https://www.madrid.es/') && !e.url.includes('&amp;')));
  assert.equal(events.find((e) => e.title.startsWith('Música coral')).district, 'Chamberí');
});

test('weather: a slim chance of rain is not called rain; the hero follows the weekend', () => {
  assert.equal(condition(61, 14), 'cloudy');
  assert.equal(condition(61, 80), 'rain');
  assert.equal(condition(95, 80), 'storm');
  const day = (date, c) => ({ date, weather: { condition: c } });
  assert.equal(headlineCondition([day('2026-12-19', 'clear'), day('2026-12-20', 'rain'), day('2026-12-23', 'snow')]), 'rain');
  assert.equal(headlineCondition([{ date: '2026-12-19', weather: null }]), null);
});

test('Madrid time converts to UTC in winter, summer and on clock-change day', () => {
  assert.equal(madridToUtc('2026-12-19', '18:00').toISOString(), '2026-12-19T17:00:00.000Z');
  assert.equal(madridToUtc('2027-07-03', '18:00').toISOString(), '2027-07-03T16:00:00.000Z');
  assert.equal(madridToUtc('2027-03-28', '12:00').toISOString(), '2027-03-28T10:00:00.000Z');
});
test('calendar files: folded by bytes, escaped, past midnight, all-day when the time is unknown', () => {
  const t = { title: 'Ёлка; песни, танцы '.repeat(6), summary: 'a\nb', travel: '' };
  const item = { title: 'x', venue: 'Sala, 1', address: '', url: 'https://a.es/', text: { ru: t } };
  const file = ics(item, { date: '2026-12-19', start: '23:00', end: '01:00' }, 'ru', '2026-12-16T02:00:00Z');
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.match(file, /DTSTART:20261219T220000Z\r\nDTEND:20261220T000000Z/);
  assert.match(file, /LOCATION:Sala\\, 1/);
  assert.match(ics(item, { date: '2026-12-31', start: null }, 'ru', '2026-12-16T02:00:00Z'), /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.equal(fold('short'), 'short');
});

test('model output is forced into a safe shape', () => {
  const i = normalize({ title: ' A  b ', url: 'javascript:alert(1)', sessions: [{ date: '2025-12-19', start: '10:00' }, { date: '2026-12-19', start: '25:00', end: '11:00' }], price: { kind: 'paid', min: -4, max: null }, fit: 99 }, 'kids', ['2026-12-19']);
  assert.deepEqual([i.title, i.url, i.price.kind, i.fit], ['A b', null, 'unknown', 5]);
  assert.deepEqual(i.sessions, [{ date: '2026-12-19', start: null, end: null }]);
  assert.doesNotThrow(() => normalize(null, 'kids', []));
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
});
const ev = (title, venue, extra = {}) => ({ title, venue, address: '', url: `https://x.es/${title}`, summary: '', price: { kind: 'unknown' }, fit: 3, sessions: [{ date: '2026-12-19', start: null, end: null }], ...extra });
test('duplicates merge and fill gaps; different events at one venue stay apart', () => {
  const out = dedupe([
    ev('Circo Price en Navidad', 'Teatro Circo Price'),
    ev('CIRCO PRICE EN NAVIDAD', 'Circo Price', { price: { kind: 'free' }, sessions: [{ date: '2026-12-19', start: '12:00', end: null }] }),
    ev('Concierto de Navidad', 'Auditorio Nacional'), ev('Concierto de órgano', 'Auditorio Nacional'),
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[0].sessions[0].start, '12:00');
  assert.equal(out[0].price.kind, 'free');
});
test('the daily cap never drops feed or Madrid with Kids events, and weekly picks come before other finds', () => {
  const feed = Array.from({ length: 10 }, (_, i) => ev(`f${i}`, '', { source: i % 2 ? 'feed' : 'guide', fit: 1 }));
  const out = capPerDay([...feed, ev('pick', '', { source: 'roundup', fit: 2 }), ev('other', '', { source: 'kids', fit: 5 })], ['2026-12-19'], () => {});
  assert.equal(out.length, 12);
  const many = Array.from({ length: 20 }, (_, i) => ev(`k${i}`, '', { source: 'kids', fit: 5 }));
  const titles = capPerDay([...feed, ...many, ev('pick', '', { source: 'roundup', fit: 2 })], ['2026-12-19'], () => {}).map((i) => i.title);
  assert.ok(titles.includes('pick') && titles.length === 18);
});
test('Madrid with Kids: occurrences grouped into shows, other days ignored, prices per family', () => {
  const api = JSON.parse(readFileSync(new URL('../fixtures/madridwithkids.json', import.meta.url))).events;
  const shows = parseGuideEvents(api, ['2026-12-19', '2026-12-20', '2026-12-23']);
  const nut = shows.find((s) => s.title === 'El Cascanueces');
  assert.deepEqual(nut.sessions.map((s) => `${s.date} ${s.start}-${s.end}`), ['2026-12-19 12:00-13:50', '2026-12-19 17:00-18:40', '2026-12-20 12:00-13:50']);
  assert.deepEqual(nut.ticket, { min: 15, max: 15 });
  const belenes = shows.find((s) => s.title === 'Belenes de la Comunidad');
  assert.deepEqual([belenes.ticket, belenes.sessions.length, belenes.sessions[0].start, belenes.description], [{ free: true }, 3, null, 'Nativity scenes & more.']);
  assert.ok(!shows.some((s) => s.title === 'Old event'));
  assert.throws(() => parseGuideEvents(undefined, []), /unexpected/);
  const [merged] = mergeGuide([nut], null, ['2026-12-19']);
  assert.deepEqual([merged.price, merged.venue, merged.source, merged.fit], [{ kind: 'paid', min: 60, max: 60 }, 'Real Teatro de Retiro', 'guide', 4]);
  assert.match(merged.summary, /^A true Christmas classic/);
});
test('link checks', async () => {
  const page = (status, body, url = 'https://x.es/a/b') => async () => ({ status, ok: status < 300, url, headers: new Headers({ 'content-type': 'text/html' }), text: async () => body });
  const item = { title: 'Títeres en el Retiro', venue: 'Teatro de Títeres', url: 'https://x.es/a/b' };
  assert.equal((await checkLink(item, page(404, ''))).ok, false);
  assert.equal((await checkLink(item, page(403, ''))).ok, true);
  assert.equal((await checkLink(item, page(200, '', 'https://x.es/'))).ok, false);
  const r = await checkLink(item, page(200, '<p>TÍTERES</p>'));
  assert.ok(r.ok && mentions(r.body, item));
  assert.ok(!mentions('otra cosa', item));
});

test('same title at different centres stays apart; same venue under a longer name merges', () => {
  const t = 'Concierto de Navidad';
  assert.equal(dedupe([ev(t, 'Centro Cultural Galileo (Chamberí)'), ev(t, 'Centro Cultural Buenavista (Salamanca)')]).length, 2);
  assert.equal(dedupe([ev(t, 'Auditorio Nacional'), ev(t, 'Auditorio Nacional de Música')]).length, 1);
});
test('merging keeps every performance', () => {
  const s = (date, start) => ({ date, start, end: null });
  const [a] = dedupe([
    ev('Títeres', 'San Pol', { sessions: [s('2026-12-19', '12:00')] }),
    ev('Títeres', 'San Pol', { sessions: [s('2026-12-19', null), s('2026-12-19', '17:00'), s('2026-12-20', '12:00')] }),
  ]);
  assert.deepEqual(a.sessions.map((x) => `${x.date} ${x.start}`), ['2026-12-19 12:00', '2026-12-19 17:00', '2026-12-20 12:00']);
});
const entry = (title, when) => `<article class="event"><h3><a href="https://www.madrid.es/x">${title}</a></h3><p class="event-date">${when}</p></article>`;
test('feed: two performances in a day, age guidance, and a changed layout', () => {
  const day = 'Sábado 19 de diciembre de 2026';
  const [two, ...rest] = parseFeed(entry('Cuentacuentos', `${day} a las 12:30 horas`) + entry('Cuentacuentos', `${day} a las 11:00 horas`), ['2026-12-19']);
  assert.deepEqual([two.sessions.map((s) => s.start), rest.length], [['11:00', '12:30'], 0]);
  assert.equal(parseFeed(entry('Teatro para mayores de 3 años', day), ['2026-12-19']).length, 1);
  assert.equal(parseFeed(entry('Gimnasia para mayores de 65 años', day), ['2026-12-19']).length, 0);
  assert.throws(() => parseFeed('<div class="card">x</div>', ['2026-12-19']), /layout/);
  assert.deepEqual(parseFeed(entry('x', day), ['2027-01-02']), []);
});
test('summer lasts until the new school year really starts', () => {
  const next = { ...cal, course: '2027-28', firstDay: '2027-09-08', lastDay: '2028-06-20', ranges: [] };
  for (const list of [[next, cal], [next]]) {
    assert.deepEqual(daysOff(editionWindow('2027-09-01'), list).map((d) => d.date.slice(8)), ['02', '03', '04', '05', '06', '07']);
  }
});

test('Canwegoo: free listings stay free, plans Gemini could not place are dropped', async () => {
  const { mergeCanwegoo } = await import('../src/assemble.js');
  const listing = (id, over = {}) => ({ id, title: id, url: `https://canwegoo.com/madrid/plan/${id}/`, venue: 'V', address: 'A', description: 'First. Second.', from: '2026-12-19', to: '2026-12-20', free: false, ...over });
  const out = mergeCanwegoo([listing('a', { free: true }), listing('b')], [
    { id: 'a', summary: '', sessions: [{ date: '2026-12-19', start: '11:00', end: null }], price: { kind: 'paid', min: 20, max: 20 }, fit: 4 },
    { id: 'b', summary: 'x', sessions: [{ date: '2026-12-23', start: '11:00', end: null }], price: { kind: 'free' }, fit: 5 },
    { id: 'zzz', summary: 'invented', sessions: [{ date: '2026-12-19', start: '11:00', end: null }], fit: 5 },
  ], ['2026-12-19', '2026-12-20', '2026-12-23']);
  assert.deepEqual(out.map((i) => i.title), ['a']);
  assert.deepEqual(out[0].price, { kind: 'free' });
  assert.equal(out[0].summary, 'First.');
});
