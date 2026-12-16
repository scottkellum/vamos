import { GoogleGenAI } from '@google/genai';
import { IMAGE_MODELS, TEXT_MODELS, USE_SEARCH } from './config.js';

/** Pull JSON out of a model reply even if it arrives fenced or with a sentence around it. */
export function parseJson(text) {
  const t = (text || '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const from = t.indexOf('{');
  const to = t.lastIndexOf('}');
  if (from === -1 || to <= from) throw new Error('reply contained no JSON');
  return JSON.parse(t.slice(from, to + 1));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = [408, 429, 500, 502, 503, 504, 529];

/** Rejects when time is up, whatever the SDK is doing. */
function within(ms, promise) {
  let timer;
  const alarm = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer after ${Math.round(ms / 1000)}s`)), ms); });
  return Promise.race([promise, alarm]).finally(() => clearTimeout(timer));
}

const outputs = (interaction) =>
  (interaction.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []);

export class Gemini {
  constructor({ apiKey = process.env.GEMINI_API_KEY, baseUrl, log = console.log, minute = 60_000, retryDelay = 5_000 } = {}) {
    if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Add it in Netlify under Project configuration → Environment variables.');
    this.ai = new GoogleGenAI({ apiKey, ...(baseUrl && { httpOptions: { baseUrl } }) });
    this.started = Date.now();
    this.minute = minute;
    this.retryDelay = retryDelay;
    this.log = log;
    this.suggestions = []; // Google requires these to be shown alongside search-grounded results
    this.usage = { input: 0, output: 0 };
  }

  /**
   * `by` is how many minutes into the build this must be finished. Netlify stops long
   * builds, so a stalled request has to give way to its fallback while there is still time.
   * Each model gets one retry for a busy server, none for a timeout.
   */
  async #create(label, models, request, by, read) {
    let lastError;
    for (const model of models.flatMap((m) => [m, m])) {
      if (lastError?.model === model && !RETRYABLE.includes(lastError.status)) continue;
      if (lastError?.model === model) await sleep(this.retryDelay);
      const left = this.started + by * this.minute - Date.now();
      if (left <= 0) { lastError ??= new Error('out of time'); break; }
      const timeout = Math.min(left, 4 * this.minute);
      try {
        const started = Date.now();
        // The SDK would otherwise retry four times by itself, restarting the timeout each time.
        const result = await within(timeout, this.ai.interactions.create({ model, store: false, ...request }, { timeout_ms: timeout, maxRetries: 0 }));
        if (result.status && result.status !== 'completed') throw new Error(`finished with status "${result.status}"`);
        const value = read(result);
        const u = result.usage || {};
        this.usage.input += (u.total_input_tokens || 0) + (u.total_tool_use_tokens || 0);
        this.usage.output += (u.total_output_tokens || 0) + (u.total_thought_tokens || 0);
        for (const step of result.steps || []) {
          if (step.type !== 'google_search_result') continue;
          for (const r of step.result || []) if (r.search_suggestions) this.suggestions.push(r.search_suggestions);
        }
        this.log(`  ${label}: ok (${model}, ${Math.round((Date.now() - started) / 1000)}s)`);
        return value;
      } catch (err) {
        lastError = Object.assign(new Error(err.message), { model, status: err.status ?? err.statusCode });
        this.log(`  ${label}: ${model} failed: ${String(err.message).slice(0, 300)}`);
      }
    }
    throw new Error(`${label}: ${lastError?.message ?? 'no model configured'}`);
  }

  json({ label, prompt, system, schema, search = false, urls = false, thinking = 'low', by = 7 }) {
    const tools = [];
    if (search && USE_SEARCH) tools.push({ type: 'google_search' });
    if (urls) tools.push({ type: 'url_context' });
    return this.#create(label, TEXT_MODELS, {
      input: prompt,
      ...(system && { system_instruction: system }),
      ...(tools.length && { tools }),
      generation_config: { thinking_level: thinking },
      response_format: { type: 'text', mime_type: 'application/json', schema },
    }, by, (r) => parseJson(r.output_text || outputs(r).filter((c) => c.type === 'text').map((c) => c.text).join('')));
  }

  image({ label, prompt, by = 9 }) {
    return this.#create(label, IMAGE_MODELS, {
      input: prompt,
      response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: '16:9', image_size: '2K' },
    }, by, (r) => {
      const image = outputs(r).find((c) => c.type === 'image' && c.data);
      if (!image) throw new Error('reply contained no image');
      return Buffer.from(image.data, 'base64');
    });
  }
}
