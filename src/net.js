import { USER_AGENT } from './config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET with a timeout and two retries on network errors and 5xx/429. */
export async function get(url, { timeout = 20_000, tries = 3, ...init } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'user-agent': USER_AGENT, ...init.headers },
        signal: AbortSignal.timeout(timeout),
      });
      if (attempt < tries && (res.status >= 500 || res.status === 429)) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (attempt >= tries) throw err;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

export async function getText(url, opts) {
  const res = await get(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

/** Run an async function over a list, at most `n` at a time, keeping order. */
export async function mapLimit(list, n, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i], i);
    }
  }));
  return out;
}
