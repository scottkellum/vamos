import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'node-html-parser';
import { sessionEnd } from '../src/dates.js';
import { ics } from '../src/ics.js';
import { renderSite } from '../src/render.js';

const iso = (d) => d.toISOString();

test('a session ends at its end time, 90 minutes after its start, or at midnight', () => {
  assert.equal(iso(sessionEnd({ date: '2026-12-19', start: '12:00', end: '13:30' })), '2026-12-19T12:30:00.000Z');
  assert.equal(iso(sessionEnd({ date: '2026-12-19', start: '17:00' })), '2026-12-19T17:30:00.000Z');
  assert.equal(iso(sessionEnd({ date: '2026-12-19', start: '22:00', end: '01:00' })), '2026-12-20T00:00:00.000Z');
  assert.equal(iso(sessionEnd({ date: '2026-12-19', start: null })), '2026-12-19T23:00:00.000Z');
  // Summer time: Madrid is UTC+2, and the night the clocks go back is 25 hours long.
  assert.equal(iso(sessionEnd({ date: '2027-07-10', start: '19:00' })), '2027-07-10T18:30:00.000Z');
  assert.equal(iso(sessionEnd({ date: '2027-10-30', start: null })), '2027-10-30T22:00:00.000Z');
  assert.equal(iso(sessionEnd({ date: '2027-10-31', start: null })), '2027-10-31T23:00:00.000Z');
});

test('calendar files end when the page hides the plan', () => {
  const item = { title: 'X', venue: 'Y', text: { en: { title: 'X', summary: 'S' } } };
  const file = ics(item, { date: '2026-12-19', start: '17:00' }, 'en', '2026-12-16T02:00:00Z');
  assert.match(file, /DTEND:20261219T173000Z/);
});

test('the page marks when each day, forecast and time is over', () => {
  const edition = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url)));
  edition.hero = { kind: 'generated', name: 'hero', sky: 'clear' };
  const html = renderSite(edition, { css: '', js: '' }).get('index.html');
  const doc = parse(html);
  for (const lang of ['es', 'en', 'ru', 'pt']) {
    const ed = doc.querySelector(`.edition[lang="${lang}"]`);
    const days = ed.querySelectorAll('section[data-done]');
    assert.equal(days.length, edition.days.length);
    assert.equal(ed.querySelectorAll('.skies li[data-done]').length, edition.days.length);
    const first = edition.days[0].date;
    const midnight = Date.parse(`${first}T23:00:00Z`); // December: Madrid is UTC+1
    assert.ok(Number(days[0].getAttribute('data-done')) >= midnight);
    assert.equal(Number(ed.querySelector('.skies li').getAttribute('data-done')), midnight);
    for (const t of ed.querySelectorAll('.time')) assert.match(t.getAttribute('data-done'), /^\d{13}$/);
    assert.ok(ed.querySelector('.ended').hasAttribute('hidden'));
    // Every table has a hidden note right after it, for when all its plans are over.
    for (const table of ed.querySelectorAll('table')) {
      const note = table.nextElementSibling;
      assert.ok(note.classList.contains('all-done') && note.hasAttribute('hidden'), lang);
    }
  }
  assert.match(doc.querySelector('.edition[lang="pt"] .ended').text, /nova edição/);
});

test('a day with a show past midnight stays until the show ends', () => {
  const edition = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url)));
  edition.hero = { kind: 'generated', name: 'hero', sky: 'clear' };
  const doc = parse(renderSite(edition, { css: '', js: '' }).get('index.html'));
  const late = edition.events.find((e) => e.sessions.some((s) => s.start && s.end && s.end < s.start));
  assert.ok(late, 'the sample has an overnight plan');
  const s = late.sessions.find((x) => x.end < x.start);
  const section = doc.querySelector(`section#en-${s.date}`);
  assert.equal(Number(section.getAttribute('data-done')), sessionEnd(s).getTime());
  assert.equal(Number(doc.querySelector(`a.sky[href="#en-${s.date}"]`).parentNode.getAttribute('data-done')), Date.parse(`${s.date}T23:00:00Z`));
});
