import { COORDS, TIMEZONE } from './config.js';
import { get } from './net.js';

/** Collapse WMO weather codes into the handful of skies the page can draw. */
export function condition(code, probability = 100) {
  if ([71, 73, 75, 77, 85, 86].includes(code)) return probability < 30 ? 'cloudy' : 'snow';
  if (code >= 95) return probability < 30 ? 'cloudy' : 'storm';
  if (code >= 51) return probability < 30 ? 'cloudy' : 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code === 3) return 'cloudy';
  if (code === 2) return 'partly';
  return 'clear';
}

export async function fetchWeather(dates) {
  const params = new URLSearchParams({
    ...COORDS,
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    timezone: TIMEZONE,
    start_date: dates[0],
    end_date: dates.at(-1),
  });
  const res = await get(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const { daily } = await res.json();
  const out = {};
  daily.time.forEach((date, i) => {
    const high = daily.temperature_2m_max[i];
    const low = daily.temperature_2m_min[i];
    if (high == null || low == null) return;
    const chance = daily.precipitation_probability_max[i];
    out[date] = {
      high: Math.round(high) || 0, // "|| 0" also turns -0 into 0
      low: Math.round(low) || 0,
      mm: Math.round((daily.precipitation_sum[i] ?? 0) * 10) / 10,
      chance: chance ?? null,
      condition: condition(daily.weather_code[i], chance ?? 100),
    };
  });
  return out;
}

const SEVERITY = ['clear', 'partly', 'cloudy', 'fog', 'rain', 'storm', 'snow'];

/** One sky for the hero image: the most notable one across Saturday and Sunday. */
export function headlineCondition(days) {
  const withWeather = days.filter((d) => d.weather);
  const weekend = withWeather.filter((d) => [0, 6].includes(new Date(`${d.date}T00:00:00Z`).getUTCDay()));
  const pool = weekend.length ? weekend : withWeather;
  if (!pool.length) return null;
  return pool.map((d) => d.weather.condition).sort((a, b) => SEVERITY.indexOf(b) - SEVERITY.indexOf(a))[0];
}
