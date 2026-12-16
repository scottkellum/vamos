(() => {
  const langs = ['es', 'en', 'ru'];
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
  const write = (l) => { try { localStorage.setItem('lang', l); } catch { /* private mode: lasts for this visit */ } };
  const apply = (lang) => {
    root.lang = lang;
    const edition = document.querySelector(`.edition[lang="${lang}"]`);
    if (edition) document.title = edition.dataset.title;
    for (const b of document.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', String(b.dataset.set === lang));
  };
  const preferred = (navigator.languages || [navigator.language || '']).map((l) => l.slice(0, 2)).find((l) => langs.includes(l));
  const saved = read();
  let lang = langs.includes(saved) ? saved : preferred || 'es';
  root.lang = lang; // before first paint, so the page never flashes in the wrong language

  document.addEventListener('DOMContentLoaded', () => {
    apply(lang);
    // A shared link to a day works whichever language the reader uses.
    const place = () => location.hash.match(/^#(?:es|en|ru)-(.+)$/)?.[1];
    if (place()) location.replace(`#${lang}-${place()}`);
    document.querySelector('.langs').addEventListener('click', (e) => {
      const button = e.target.closest('[data-set]');
      if (!button) return;
      // Keep the reader at the same heading when the text changes length.
      const heads = [...document.querySelectorAll(`.edition[lang="${lang}"] [data-place]`)];
      const here = heads.filter((h) => h.getBoundingClientRect().top < innerHeight / 2).pop();
      const top = here?.getBoundingClientRect().top;
      lang = button.dataset.set;
      write(lang);
      apply(lang);
      if (place()) history.replaceState(null, '', `#${lang}-${place()}`);
      const there = here && document.querySelector(`.edition[lang="${lang}"] [data-place="${here.dataset.place}"]`);
      if (there && scrollY > 0) scrollBy(0, there.getBoundingClientRect().top - top);
    });
  });
})();
