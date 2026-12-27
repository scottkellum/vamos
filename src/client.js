(() => {
  const langs = ['es', 'en', 'ru', 'pt'];
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
  const write = (l) => { try { localStorage.setItem('lang', l); } catch { /* private mode: lasts for this visit */ } };
  const apply = (lang) => {
    root.lang = lang;
    const edition = document.querySelector(`.edition[lang="${lang}"]`);
    if (edition) document.title = edition.dataset.title;
    for (const b of document.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', String(b.dataset.set === lang));
  };
  // The page is rebuilt once a week, so whatever is over is hidden here, by the reader's clock.
  // Each day, forecast and time carries data-done: the moment it ends, in UTC milliseconds.
  const shown = (el) => !el.hidden;
  const tidy = () => {
    const now = Date.now();
    for (const el of document.querySelectorAll('[data-done]')) el.hidden = Number(el.dataset.done) <= now;
    for (const tr of document.querySelectorAll('tbody tr')) {
      const times = [...tr.querySelectorAll('.time')];
      tr.hidden = times.length > 0 && !times.some(shown); // plans without dates (most day trips) always stay
    }
    for (const note of document.querySelectorAll('.all-done')) {
      const table = note.previousElementSibling;
      note.hidden = [...table.querySelectorAll('tbody tr')].some(shown);
      table.hidden = !note.hidden; // no empty table for screen readers to announce
    }
    for (const edition of document.querySelectorAll('.edition')) {
      const skies = edition.querySelector('.skies');
      const left = [...skies.children].filter(shown).length;
      skies.hidden = left === 0;
      edition.querySelector('.panel').classList.toggle('many', left > 4 || left === 0);
      edition.querySelector('.ended').hidden = [...edition.querySelectorAll('section[data-done]')].some(shown);
    }
  };
  const preferred = (navigator.languages || [navigator.language || '']).map((l) => l.slice(0, 2)).find((l) => langs.includes(l));
  const saved = read();
  let lang = langs.includes(saved) ? saved : preferred || 'es';
  root.lang = lang; // before first paint, so the page never flashes in the wrong language

  document.addEventListener('DOMContentLoaded', () => {
    tidy();
    setInterval(tidy, 60_000);
    // Timers sleep in background tabs and pages restored from the back-forward cache.
    addEventListener('pageshow', tidy);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tidy(); });
    apply(lang);
    // A shared link to a day works whichever language the reader uses.
    const place = () => location.hash.match(/^#(?:es|en|ru|pt)-(.+)$/)?.[1];
    if (place()) location.replace(`#${lang}-${place()}`);
    document.querySelector('.langs').addEventListener('click', (e) => {
      const button = e.target.closest('[data-set]');
      if (!button) return;
      // Keep the reader at the same plan when the text changes length: every language lists the same ones in the same order.
      const marks = () => [...document.querySelectorAll(`.edition[lang="${lang}"] :is(section, tbody tr)`)].filter((m) => !m.closest('[hidden]'));
      const before = marks().map((m) => m.getBoundingClientRect().top);
      const here = before.findLastIndex((top) => top < innerHeight / 2);
      lang = button.dataset.set;
      write(lang);
      apply(lang);
      if (place()) history.replaceState(null, '', `#${lang}-${place()}`);
      if (here >= 0 && scrollY > 0) scrollBy({ top: marks()[here].getBoundingClientRect().top - before[here], behavior: 'instant' });
    });
  });
})();
