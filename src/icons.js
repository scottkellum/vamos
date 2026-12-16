const svg = (body) => `<svg class="icon" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const CLOUD = 'M14 32a8 8 0 0 1 .6-16A11 11 0 0 1 35.500 18.500 7 7 0 0 1 35 32Z';
const SUN = '<circle cx="24" cy="24" r="8.500" fill="var(--sun)" stroke="var(--sun)"/><path stroke="var(--sun)" d="M24 5v4M24 39v4M5 24h4M39 24h4M10.600 10.600l2.800 2.800M34.600 34.600l2.800 2.800M10.600 37.400l2.800-2.800M34.600 13.400l2.800-2.800"/>';

export const ICONS = {
  clear: svg(SUN),
  partly: svg(`<circle cx="33" cy="15" r="7" fill="var(--sun)" stroke="var(--sun)"/><path fill="var(--panel)" d="M13 38a8 8 0 0 1 .6-16A11 11 0 0 1 34.500 24.500 7 7 0 0 1 34 38Z"/>`),
  cloudy: svg(`<path d="M20 12a9 9 0 0 1 16 2 6.500 6.500 0 0 1 4 10"/><path d="M12 38a8 8 0 0 1 .6-16A11 11 0 0 1 33.500 24.500 7 7 0 0 1 33 38Z"/>`),
  fog: svg(`<path d="M14 26a8 8 0 0 1 .6-14A11 11 0 0 1 35.500 14.500 7 7 0 0 1 37 26M9 33h30M14 40h20"/>`),
  rain: svg(`<path d="${CLOUD}"/><path d="M16 38l-2 5M25 38l-2 5M34 38l-2 5"/>`),
  storm: svg(`<path d="${CLOUD}"/><path stroke="var(--sun)" d="M26 29l-5 7h6l-4 7"/>`),
  snow: svg(`<path d="${CLOUD}"/><path d="M15 39v.1M24 39v.1M33 39v.1M19.500 44v.1M28.500 44v.1" stroke-width="4"/>`),
};
