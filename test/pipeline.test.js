import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { createEdition, writeSite } from '../scripts/build.js';
import { editionWindow } from '../src/dates.js';
import { Gemini } from '../src/gemini.js';

// The real pipeline and the real Google SDK, talking to a stand-in for the Gemini API.

const seen = [];
let mode = {};
let server;
let baseUrl;
const realFetch = globalThis.fetch;

const item = (title, over = {}) => ({
  title, url: `https://venue.example.es/plan/${encodeURIComponent(title)}`, summary: `About ${title}`, venue: 'Teatro Pradillo', address: 'Calle de Pradillo 12, Madrid',
  sessions: [{ date: '2026-12-19', start: '12:00', end: '13:00' }, { date: '2026-12-20', start: null, end: null }, { date: '2026-12-23', start: '17:30', end: null }],
  price: { kind: 'paid', min: 32, max: 40 }, fit: 5, ...over,
});

function reply(body) {
  const prompt = body.input;
  const block = () => JSON.parse(prompt.match(/<source>\n([\s\S]*)\n<\/source>/)[1]);
  if (body.response_format.type === 'image') return null;
  if (prompt.startsWith('Write each entry')) {
    return { items: block().map((i) => ({ id: i.id, ...Object.fromEntries(['es', 'en', 'ru', 'pt'].map((l) => [l, { title: `${i.title} (${l})`, summary: i.summary, travel: i.travel }])) })) };
  }
  if (prompt.includes('Madrid with Kids calendar') || prompt.includes('family events guide')) {
    return { items: block().map((i) => ({ id: i.id, summary: `Guide: ${i.title}`, venue: 'Wrong venue', address: '', sessions: [], price: i.ticket ? { kind: 'paid', min: i.ticket.min * 3, max: i.ticket.max * 4 } : { kind: 'unknown', min: null, max: null }, fit: 5 })) };
  }
  if (prompt.includes('Canwegoo')) {
    // Dálmatas: one session in range, one before the edition, one on a date the listing doesn't run (Alicia is 19 Dec only).
    return { items: block().map((i) => ({ id: i.id, summary: `Canwegoo: ${i.title}`, venue: 'Wrong venue', address: '', price: { kind: 'paid', min: 100, max: 114 }, fit: 5,
      sessions: i.title.startsWith('101') ? [{ date: '2026-12-19', start: '12:00', end: null }, { date: '2026-12-12', start: '12:00', end: null }] : [{ date: '2026-12-19', start: '12:00', end: null }, { date: '2026-12-20', start: '12:00', end: null }] })) };
  }
  if (prompt.includes('weekly picks') || prompt.includes("this week's roundup")) return { items: [item('Copiar', { venue: 'Nave 10 Matadero' })] };
  if (prompt.includes('city council')) return { items: block().map((i) => ({ id: i.id, summary: 'From the feed', venue: 'Somewhere else', address: '', sessions: i.sessions, price: { kind: 'free', min: null, max: null }, fit: 4 })) };
  if (prompt.includes('children\'s events')) return { items: [item('Títeres de la luna'), item('Muerto'), item('Evento antiguo', { sessions: [{ date: '2025-12-20', start: '12:00', end: null }] }), item('<script>alert(1)</script>', { venue: '"><img src=x onerror=alert(1)>' })] };
  if (prompt.includes('official listings')) return { items: [item('TÍTERES DE LA LUNA'), item('Feria de artesanía', { venue: 'Paseo de Recoletos', price: { kind: 'free', min: null, max: null } })] };
  if (prompt.includes('half-day trips')) return { items: [item('Granja escuela', { sessions: [], travel: 'C-8 to Cercedilla', minutes: 70 })] };
  if (prompt.includes('weekend trips')) return { items: [item('Segovia', { sessions: [], travel: 'AVE to Segovia Guiomar', minutes: 75 })] };
  return { items: [item(prompt.includes('concerts') ? 'Coro de voces blancas' : 'Museo de Ciencias', { venue: prompt.includes('concerts') ? 'Auditorio Nacional' : 'Museo Nacional de Ciencias Naturales' })] };
}

before(async () => {
  const picture = (await sharp({ create: { width: 2752, height: 1536, channels: 3, background: '#8899aa' } }).jpeg().toBuffer()).toString('base64');
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      seen.push({ url: req.url, key: req.headers['x-goog-api-key'], body });
      const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
      if (mode.hang && /children's events/.test(String(body.input))) return undefined;
      if (mode.busy) return send(503, { error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } });
      if (mode.down || (mode.retired && body.model === 'gemini-4-hydrogen') || (mode.noImage && body.response_format.type === 'image')) {
        return send(404, { error: { code: 404, message: 'model not found', status: 'NOT_FOUND' } });
      }
      const data = reply(body);
      const steps = data
        ? [{ type: 'google_search_call', id: 's1', arguments: { queries: ['x'] } }, { type: 'google_search_result', call_id: 's1', result: [{ search_suggestions: '<div>títeres madrid</div>' }] },
          { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(data) }] }]
        : [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: picture }] }];
      return send(200, { id: 'v1_x', object: 'interaction', model: body.model, status: 'completed', steps, usage: { total_input_tokens: 10, total_output_tokens: 5 } });
    });
  }).listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const feed = await readFile(new URL('../fixtures/feed.html', import.meta.url), 'utf8');
  const guide = JSON.parse(await readFile(new URL('../fixtures/madridwithkids.json', import.meta.url), 'utf8'));
  const canwegoo = JSON.parse(await readFile(new URL('../fixtures/canwegoo.json', import.meta.url), 'utf8'));
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (url.startsWith(baseUrl)) return realFetch(input, init);
    const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
    if (url.includes('madrid-events-calendar-rss')) return html(feed);
    if (url.includes('madridwithkids.com/wp-json/tribe')) return Response.json(guide);
    if (url.includes('madridwithkids.com/wp-json/wp/v2/posts')) {
      return Response.json([{ date: '2026-12-13T12:00:00', link: 'https://madridwithkids.com/things-to-do-december-12-20/', title: { rendered: 'Things to do in Madrid with Kids (December 12 &#8211; 20)' }, content: { rendered: '<p>MY WEEKLY PICK <a href="https://tienda.example.es/copiar/">Copiar</a></p>' } }]);
    }
    if (url === 'https://canwegoo.com/madrid/buscar/') return html('<link rel="preload" href="/core-madrid.json?v=1" as="fetch">');
    if (url === 'https://canwegoo.com/core-madrid.json?v=1') return Response.json(canwegoo);
    if (url.includes('calendario-escolar')) return html('<a href="https://www.comunidad.madrid/docs/2026-10/calendario-escolar_26-27.pdf?VersionId=TMm19LC9asrZNLdrBtdv_avtVNWH77h8">x</a>');
    if (url.includes('open-meteo')) {
      const time = []; for (let d = 19; d <= 23; d++) time.push(`2026-12-${d}`);
      return Response.json({ daily: { time, weather_code: time.map(() => 63), temperature_2m_max: time.map(() => 11.2), temperature_2m_min: time.map(() => -0.3), precipitation_sum: time.map(() => 4), precipitation_probability_max: time.map(() => 90) } });
    }
    if (url.includes('Muerto')) return html('gone', 404);
    return html(`<main><h1>${decodeURIComponent(url)}</h1><a href="/x">Event</a></main>`);
  };
});
after(() => { globalThis.fetch = realFetch; server.close(); });

const run = (m = {}, previous = null) => {
  mode = m;
  seen.length = 0;
  const lines = [];
  const log = (l) => lines.push(l);
  return createEdition({ gemini: new Gemini({ apiKey: 'test-key', baseUrl, log, retryDelay: 1, minute: m.minute }), window: editionWindow('2026-12-16'), previous, log }).then((r) => ({ ...r, lines }));
};

test('a full edition', async () => {
  const { edition, images } = await run();
  assert.deepEqual(edition.days.map((d) => d.date), ['2026-12-19', '2026-12-20', '2026-12-23']);
  assert.equal(edition.days[0].weather.low, 0);
  assert.equal(edition.hero.kind, 'generated');
  assert.ok(!JSON.stringify(edition).includes('search_suggestions') && edition.suggestions === undefined);

  const titles = edition.events.map((e) => e.title);
  assert.ok(!titles.includes('Muerto'), 'dead link dropped');
  assert.ok(!titles.includes('Evento antiguo'), 'wrong year dropped');
  assert.equal(titles.filter((t) => /títeres de la luna/i.test(t)).length, 1, 'duplicate merged');
  const nutcracker = edition.events.find((e) => e.title === 'El Cascanueces');
  assert.equal(nutcracker.source, 'guide');
  assert.equal(nutcracker.venue, 'Real Teatro de Retiro', 'guide facts are not overwritten');
  assert.deepEqual(nutcracker.sessions.map((s) => s.start), ['12:00', '17:00', '12:00'], 'one show, every performance');
  assert.deepEqual(nutcracker.price, { kind: 'paid', min: 45, max: 60 });
  assert.equal(edition.events.find((e) => e.title === 'Belenes de la Comunidad').price.kind, 'free');
  assert.ok(!titles.includes('Old event'));
  assert.ok(titles.includes('Copiar'), 'weekly pick kept');
  const cwgPrompt = seen.find((r) => /Canwegoo/.test(r.body.input)).body.input;
  for (const gone of ['Campamento', 'Aranjuez', 'Muestra del Libro', 'Función agotada', 'Ya pasó']) assert.ok(!cwgPrompt.includes(gone), `${gone} filtered out before Gemini`);
  const dalmatas = edition.events.find((e) => e.title === '101 Dálmatas, The Show');
  assert.equal(dalmatas.source, 'canwegoo');
  assert.equal(dalmatas.url, 'https://canwegoo.com/madrid/plan/101-dalmatas-the-show-f63f93/');
  assert.equal(dalmatas.venue, 'Gran Teatro CaixaBank Príncipe Pío', 'listing facts are not overwritten');
  assert.deepEqual(dalmatas.sessions.map((s) => s.date), ['2026-12-19'], 'only dates in the edition');
  const alicia = edition.events.find((e) => e.title.startsWith('Alicia en el País'));
  assert.deepEqual(alicia.sessions.map((s) => s.date), ['2026-12-19'], 'only dates the listing runs');
  assert.match(seen.find((r) => /roundup from Madrid with Kids/.test(r.body.input)).body.input, /tienda\.example\.es\/copiar/);
  const galileo = edition.events.find((e) => e.title.startsWith('Escuela de pequeños'));
  assert.equal(galileo.venue, 'Centro Cultural Galileo (Chamberí)', 'feed facts are not overwritten');
  assert.match(galileo.url, /^https:\/\/www\.madrid\.es\//);

  assert.ok(seen.every((r) => r.key === 'test-key' && /interactions/.test(r.url) && r.body.store === false));
  const kids = seen.find((r) => /children's events/.test(r.body.input)).body;
  assert.deepEqual(kids.tools, [{ type: 'google_search' }, { type: 'url_context' }]);
  assert.equal(kids.response_format.mime_type, 'application/json');
  assert.equal(kids.generation_config.thinking_level, 'low');
  assert.deepEqual(seen.find((r) => r.body.response_format.type === 'image').body.response_format, { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '16:9', image_size: '2K' });

  const dist = await mkdtemp(join(tmpdir(), 'vamos-'));
  await writeSite(dist, edition, images);
  const html = await readFile(join(dist, 'index.html'), 'utf8');
  assert.ok(['es', 'en', 'ru', 'pt'].every((l) => html.includes(`data-set="${l}"`)) && html.includes('madridwithkids.com'));
  assert.ok(!html.includes('<script>alert') && !html.includes('<img src=x'), 'model text is escaped');
  const files = new Set(await readdir(join(dist, 'ics')));
  const links = [...html.matchAll(/href="\/ics\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.length > 30 && links.every((l) => files.has(l)), 'every time links to a calendar file that exists');
  for (const id of [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])) assert.ok(html.includes(`id="${id}"`));
});

test('a retired model and a failed image do not stop the edition', async () => {
  const { edition } = await run({ retired: true, noImage: true });
  assert.ok(edition.events.length > 10);
  assert.equal(edition.hero.kind, 'photo');
  assert.equal(edition.hero.sky, 'rain');
});

test('if Gemini is down the build fails, leaving the live site alone', async () => {
  await assert.rejects(run({ down: true }), /every event search failed/);
});

test('a busy server gets one retry per model, not the SDK’s five', async () => {
  await assert.rejects(run({ busy: true }), /every event search failed/);
  assert.equal(seen.filter((r) => /children's events/.test(r.body.input)).length, 4);
});

test('a request that never answers is abandoned in time for the rest to go out', async () => {
  const started = Date.now();
  const { edition, lines } = await run({ hang: true, minute: 300 });
  assert.ok(Date.now() - started < 8_000);
  assert.ok(lines.some((l) => /"kids" failed/.test(l)));
  assert.ok(edition.events.length > 10 && edition.events[0].text.ru.title.endsWith('(ru)'));
});
