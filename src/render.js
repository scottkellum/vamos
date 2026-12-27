import { createHash } from 'node:crypto';
import { CANWEGOO, FEED_URL, GUIDE_PAGES, KIDS_GUIDE, LANGS, LISTING_PAGES, SCHOOL_CALENDAR_URL, SITE_NAME, TIMEZONE } from './config.js';
import { addDays, madridToUtc, sessionEnd } from './dates.js';
import { HERO_WIDTHS } from './hero.js';
import { LANG_NAME, LOCALE, UI } from './i18n.js';
import { ICONS } from './icons.js';
import { ics, icsName } from './ics.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = (iso) => new Date(`${iso}T12:00:00Z`);
const fmt = (lang, opts) => new Intl.DateTimeFormat(LOCALE[lang], { timeZone: 'UTC', ...opts });
const capital = (s, lang) => s.charAt(0).toLocaleUpperCase(LOCALE[lang]) + s.slice(1);
const dayName = (lang, iso) => capital(fmt(lang, { weekday: 'long' }).format(date(iso)), lang);
// When something is over, in UTC milliseconds. The page script hides it from then on (src/client.js).
const doneAt = (iso) => madridToUtc(addDays(iso, 1), '00:00').getTime();

const mapsUrl = (item) =>
  `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: [item.venue, item.address || 'Madrid'].filter(Boolean).join(', ') })}`;

function priceText(price, lang) {
  if (price.kind === 'free') return UI[lang].free;
  if (price.kind !== 'paid') return UI[lang].noPrice;
  const f = new Intl.NumberFormat(LOCALE[lang], { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  return price.min === price.max ? f.format(price.min) : f.formatRange(price.min, price.max);
}

function forecast(day, lang) {
  const t = UI[lang];
  const w = day.weather;
  const num = new Intl.NumberFormat(LOCALE[lang]);
  return `<li data-done="${doneAt(day.date)}"><a class="sky" href="#${lang}-${day.date}">
<span class="sky-day">${esc(dayName(lang, day.date))}</span>
<span class="sky-date">${esc(fmt(lang, { day: 'numeric', month: 'long' }).format(date(day.date)))}</span>
${w ? `${ICONS[w.condition]}
<span class="temps"><span class="high"><span class="vh">${t.high} </span>${num.format(w.high)}°</span> <span class="low"><span class="vh">${t.low} </span>${num.format(w.low)}°</span></span>
<span class="sky-name">${t.sky[w.condition]}</span>
<span class="wet">${num.format(w.mm)} ${lang === 'ru' ? 'мм' : 'mm'}${w.chance == null ? '' : ` · ${new Intl.NumberFormat(LOCALE[lang], { style: 'percent' }).format(w.chance / 100)}`}<span class="vh"> ${t.rain}</span></span>` : `<span class="sky-name">${t.noForecast}</span>`}
</a></li>`;
}

function timeCell(item, sessions, lang, withDay) {
  const t = UI[lang];
  if (!sessions.length) return item.minutes ? `<span class="quiet">${t.minutes(item.minutes)}</span>` : '';
  return sessions.map((s) => {
    const clock = s.start ? `${s.start}${s.end ? `–${s.end}` : ''}` : t.noTime;
    const label = withDay ? `${fmt(lang, { weekday: 'short', day: 'numeric' }).format(date(s.date))}, ${s.start ? clock : t.noTime.toLocaleLowerCase(LOCALE[lang])}` : clock;
    return `<a class="time${s.start ? '' : ' tbc'}${withDay ? ' dated' : ''}" data-done="${sessionEnd(s).getTime()}" href="/ics/${esc(icsName(item, s, lang))}" download title="${t.addTo}">${esc(label)}<span class="vh">. ${t.addTo}</span></a>`;
  }).join('\n');
}

function row(item, sessions, lang, withDay = false) {
  const t = UI[lang];
  const text = item.text[lang];
  const place = item.venue || item.address;
  const name = item.url ? `<a href="${esc(item.url)}">${esc(text.title)}</a>` : esc(text.title);
  return `<tr role="row">
<th class="c-name" role="rowheader" scope="row">${name}</th>
<td class="c-desc" role="cell">${esc(text.summary)}${text.travel ? `<span class="travel">${esc(text.travel)}</span>` : ''}</td>
<td class="c-time" role="cell">${timeCell(item, sessions, lang, withDay)}</td>
<td class="c-place" role="cell">${place ? `<a href="${esc(mapsUrl(item))}" title="${t.map}">${esc(place)}</a>` : ''}</td>
<td class="c-price" role="cell">${esc(priceText(item.price, lang))}</td>
</tr>`;
}

// Column names are announced by screen readers but not shown.
const table = (rows, lang, labelledby) => `<table role="table" aria-labelledby="${labelledby}">
<colgroup><col><col><col><col><col></colgroup>
<thead class="vh" role="rowgroup"><tr role="row">${UI[lang].columns.map((c) => `<th role="columnheader" scope="col">${c}</th>`).join('')}</tr></thead>
<tbody role="rowgroup">
${rows.join('\n')}
</tbody>
</table>`;

// Shown by the page script when every plan in a table is over.
const allDone = (text) => `<p class="quiet all-done" hidden>${text}</p>`;

function daySection(day, items, lang) {
  const id = `${lang}-${day.date}`;
  const on = items
    .map((item) => ({ item, sessions: item.sessions.filter((s) => s.date === day.date) }))
    .filter((x) => x.sessions.length)
    .sort((a, b) => (a.sessions[0].start || '99').localeCompare(b.sessions[0].start || '99') || b.item.fit - a.item.fit);
  // A day stays until midnight, or until its last plan ends if that runs later (a show from 22:00 to 01:00).
  const done = Math.max(doneAt(day.date), ...on.flatMap((x) => x.sessions.map((s) => sessionEnd(s).getTime())));
  return `<section id="${id}" data-done="${done}">
<h2 id="${id}-h">${esc(dayName(lang, day.date))} <span>${esc(fmt(lang, { day: 'numeric', month: 'long' }).format(date(day.date)))}</span></h2>${day.holiday ? `
<p class="holiday">${esc(day.holiday[lang])}</p>` : ''}
${on.length ? `${table(on.map((x) => row(x.item, x.sessions, lang)), lang, `${id}-h`)}\n${allDone(UI[lang].dayDone)}` : `<p class="quiet">${UI[lang].emptyDay}</p>`}
</section>`;
}

function tripSection(key, items, lang) {
  const id = `${lang}-${key}`;
  return `<section id="${id}">
<h2 id="${id}-h">${UI[lang][key]}</h2>
${items.length ? `${table(items.map((i) => row(i, i.sessions, lang, true)), lang, `${id}-h`)}\n${allDone(UI[lang].empty)}` : `<p class="quiet">${UI[lang].empty}</p>`}
</section>`;
}

function edition(e, lang) {
  const t = UI[lang];
  const first = date(e.days[0].date);
  const last = date(e.days.at(-1).date);
  const range = fmt(lang, { day: 'numeric', month: 'long' }).formatRange(first, last);
  return `<main class="edition" lang="${lang}" data-title="${esc(`${t.title}, ${range}`)}">
<div class="panel${e.days.length > 4 ? ' many' : ''}">
<h1>${t.title}${e.sample ? ` <small>${t.sample}</small>` : ''}</h1>
<ul class="skies">
${e.days.map((d) => forecast(d, lang)).join('\n')}
</ul>
</div>
<div class="plans">
<p class="ended" hidden>${t.ended}</p>
${e.days.map((d) => daySection(d, e.events, lang)).join('\n')}
${tripSection('around', e.around, lang)}
${tripSection('getaways', e.getaways, lang)}
</div>
</main>`;
}

const host = (u) => new URL(u).hostname.replace(/^www\./, '');

function footer(e, lang) {
  const t = UI[lang];
  const { hero } = e;
  const credit = hero.kind === 'photo'
    ? `${t.photo}: <a href="${esc(hero.credit.url)}">${esc(hero.credit.author)}</a>, <a href="${esc(hero.credit.licenseUrl)}">${esc(hero.credit.license)}</a> (${t.cropped})`
    : t.generated;
  const sources = [FEED_URL, KIDS_GUIDE, CANWEGOO, ...LISTING_PAGES.slice(0, 1), LISTING_PAGES[2], ...GUIDE_PAGES, SCHOOL_CALENDAR_URL];
  const updated = new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: 'long', timeZone: TIMEZONE }).format(new Date(e.generatedAt));
  return `<div data-l="${lang}" lang="${lang}">
<p>${t.prices}</p>
<p>${t.updated} ${esc(updated)}. ${credit}. <a href="https://open-meteo.com/">${t.weather}</a>.</p>
<p>${t.sources}: ${sources.map((s) => `<a href="${esc(s)}">${esc(host(s))}</a>`).filter((s, i, all) => all.indexOf(s) === i).join(', ')}.</p>
</div>`;
}

/** Everything the site serves apart from fonts and images, as path → contents. */
export function renderSite(e, { css, js }) {
  const files = new Map();
  const es = UI.es;
  const srcset = (ext) => HERO_WIDTHS.map((w) => `/img/${e.hero.name}-${w}.${ext} ${w}w`).join(', ');
  const script = js.trim();
  const hash = createHash('sha256').update(script).digest('base64');

  files.set('index.html', `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${es.title}</title>
<meta name="description" content="${es.description}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fceadb">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1d0f10">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/noto-serif-display-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/sofia-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${css.trim()}</style>
<script>${script}</script>
</head>
<body>
<header>
<p class="mark">${SITE_NAME}</p>
<div class="langs" role="group" aria-label="Idioma, Language, Язык">
${LANGS.map((l) => `<button type="button" data-set="${l}" lang="${l}" aria-pressed="${l === 'es'}"><span class="lang-name">${LANG_NAME[l]}</span><span class="lang-code" aria-hidden="true">${l.toUpperCase()}</span></button>`).join('\n')}
</div>
</header>
<figure class="hero">
<picture>
<source type="image/avif" srcset="${srcset('avif')}" sizes="100vw">
<img src="/img/${e.hero.name}-1400.jpg" srcset="${srcset('jpg')}" sizes="100vw" width="2200" height="1100" alt="" fetchpriority="high">
</picture>
<figcaption class="vh">${LANGS.map((l) => `<span data-l="${l}" lang="${l}">${UI[l].scene[e.hero.sky]}</span>`).join('')}</figcaption>
</figure>
${LANGS.map((l) => edition(e, l)).join('\n')}
<footer>
${LANGS.map((l) => footer(e, l)).join('\n')}
</footer>
</body>
</html>
`);

  for (const item of [...e.events, ...e.around, ...e.getaways]) {
    for (const s of item.sessions) for (const l of LANGS) files.set(`ics/${icsName(item, s, l)}`, ics(item, s, l, e.generatedAt));
  }

  files.set('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="3" fill="#7d1a2a"/><path d="M6 8h5.500l4.500 12 4.500-12H26l-8 18h-4Z" fill="#ffbe55"/></svg>');
  files.set('edition.json', JSON.stringify(e));
  files.set('_headers', `/*
  Content-Security-Policy: default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/ics/*
  Content-Type: text/calendar; charset=utf-8
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/img/*
  Cache-Control: public, max-age=86400
`);
  return files;
}
