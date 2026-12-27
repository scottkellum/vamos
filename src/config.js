// Everything you are likely to want to change lives here.

export const SITE_NAME = 'Vamos';
export const TIMEZONE = 'Europe/Madrid';
export const LANGS = ['es', 'en', 'ru', 'pt'];

/** Tried in order: if a model is retired or overloaded, the next one takes over. */
export const TEXT_MODELS = (process.env.GEMINI_MODELS || 'gemini-4-hydrogen,gemini-3.8-flash')
  .split(',').map((s) => s.trim()).filter(Boolean);
export const IMAGE_MODELS = (process.env.GEMINI_IMAGE_MODELS || 'gemini-nano-banana-2.1,gemini-3.1-flash-image')
  .split(',').map((s) => s.trim()).filter(Boolean);

/** Set GEMINI_SEARCH=off to research only from the listed pages (see README). */
export const USE_SEARCH = process.env.GEMINI_SEARCH !== 'off';

export const HOUSEHOLD =
  'a family of four (two adults, a 6-year-old and a 3-year-old) living in Chamberí, Madrid, Spain. ' +
  'They have no car: they walk and use metro, buses and trains';

export const COORDS = { latitude: 40.434, longitude: -3.704 };

export const FEED_URL = 'https://madrid-events-calendar-rss.netlify.app/';
/** A family events guide; its calendar and weekly roundup are read first. */
export const KIDS_GUIDE = 'https://madridwithkids.com/';
/** Children's plans across the Comunidad de Madrid; read from the data file behind its search page. */
export const CANWEGOO = 'https://canwegoo.com/madrid/buscar/';
export const SCHOOL_CALENDAR_URL = 'https://www.comunidad.madrid/educacion/calendario-escolar';

/** Pages we download ourselves and hand to Gemini as compact text. */
export const LISTING_PAGES = [
  'https://www.madridcitytourism.com/en/whats-on-madrid/what-to-do-this-weekend-madrid',
  'https://www.madridcitytourism.com/en/whats-on-madrid/events-calendar',
  'https://www.comunidad.madrid/en/cultura/agenda-cultural-comunidad-madrid',
];

/** Pages that refuse automated downloads; Gemini's own URL tool may be able to read them. */
export const GUIDE_PAGES = [
  'https://www.lonelyplanet.com/destinations/spain/madrid',
  'https://www.atlasobscura.com/things-to-do/madrid-spain',
];

/** The feed includes activities run by, and for members of, senior centres. */
export const SKIP_SENIOR_ACTIVITIES = true;

export const MAX_EVENTS_PER_DAY = 18;
export const MAX_TRIPS = 8;

export const USER_AGENT = 'Mozilla/5.0 (compatible; weekend-digest/1.0)';
