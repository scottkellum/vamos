import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { headlineCondition } from './weather.js';

export const HERO_WIDTHS = [800, 1400, 2200];

const SPOTS = [
  'Plaza de Olavide in Chamberí, with its round fountain and café terraces',
  'Gran Vía seen from Calle de Alcalá, with the Metrópolis building',
  'the Templo de Debod park looking towards the Royal Palace',
  'the boating lake in El Retiro park with the Alfonso XII monument',
  'Plaza Mayor with its red façades and slate spires',
  'the rooftops of central Madrid with the Sierra de Guadarrama on the horizon',
  'Plaza de Cibeles with the fountain and the Palacio de Comunicaciones',
  'a street of wrought-iron balconies in Chamberí',
];
const SKY = {
  clear: 'a cloudless, luminous deep-blue sky and crisp low shadows',
  partly: 'a bright blue sky with scattered white clouds',
  cloudy: 'an overcast sky with soft, even light',
  fog: 'morning fog softening the buildings in the distance',
  rain: 'steady rain, wet paving with reflections, a few people under umbrellas',
  storm: 'dark, dramatic storm clouds and wet, reflective streets',
  snow: 'falling snow and a fresh layer of snow on roofs and railings',
};
const SEASON = ['winter', 'winter', 'early spring', 'spring', 'spring', 'early summer', 'high summer', 'high summer', 'early autumn', 'autumn', 'late autumn', 'winter'];

export function heroPrompt(days, sky) {
  const first = days[0].date;
  const month = Number(first.slice(5, 7));
  const week = Math.floor(Date.parse(first) / (7 * 864e5));
  const temps = days.filter((d) => d.weather).map((d) => d.weather);
  const range = temps.length ? `, ${Math.min(...temps.map((t) => t.low))} to ${Math.max(...temps.map((t) => t.high))} °C, with people dressed for it` : '';
  const festive = first.slice(5) >= '12-01' || first.slice(5) <= '01-06' ? ' Tasteful Christmas street lights are up.' : '';
  return `A realistic wide editorial photograph of Madrid, Spain: ${SPOTS[week % SPOTS.length]}. The weather is ${SKY[sky]}. It is daytime in ${SEASON[month - 1]}${range}.${festive}
Shot at eye level or slightly above on a 35 mm lens, natural colour, architecture true to the real place. Keep the main subject in the middle third so the image can be cropped. Any people are small, distant and unrecognisable. No text, logos, borders or watermarks.`;
}

async function variants(input, name) {
  const files = new Map();
  for (const width of HERO_WIDTHS) {
    // Crop to 2:1, resizing up slightly if the source is a little smaller than the largest size.
    const base = sharp(input).rotate().resize(width, Math.round(width / 2), { fit: 'cover', position: 'centre' });
    files.set(`${name}-${width}.avif`, await base.clone().avif({ quality: 55 }).toBuffer());
    files.set(`${name}-${width}.jpg`, await base.clone().jpeg({ quality: 78, mozjpeg: true }).toBuffer());
  }
  return files;
}

const PHOTO_FOR = { clear: 'clear', partly: 'cloud', cloudy: 'cloud', fog: 'cloud', rain: 'rain', storm: 'rain', snow: 'snow' };

/** A picture generated for this forecast, or a real photo of the same sky if that fails. */
export async function makeHero({ gemini, days, log }) {
  const sky = headlineCondition(days) ?? 'clear';
  const name = `hero-${days[0].date}`;
  if (gemini) {
    try {
      const image = await gemini.image({ label: 'hero image', prompt: heroPrompt(days, sky) });
      return { hero: { kind: 'generated', sky, name }, files: await variants(image, name) };
    } catch (err) {
      log(`WARNING ${err.message}. Using a library photo instead.`);
    }
  }
  const key = PHOTO_FOR[sky];
  const dir = new URL('../assets/photos/', import.meta.url);
  const credits = JSON.parse(await readFile(new URL('credits.json', dir)));
  const files = await variants(await readFile(new URL(`${key}.jpg`, dir)), name);
  return { hero: { kind: 'photo', sky, name, credit: credits[key] }, files };
}

