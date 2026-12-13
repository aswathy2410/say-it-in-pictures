// worker.js — the AI backend for "Say it in pictures". Runs on Cloudflare Workers (free plan).
//
//   POST /understand  { "sentence": "A boy is running" }
//        -> { "items": [ {"word":"A","draw":null}, {"word":"boy","draw":"a boy"}, ... ] }
//        An open language model (Llama 3.1 8B) decides which words get a picture and what to draw.
//
//   GET  /picture?draw=a%20boy&style=colour|line
//        -> JPEG line drawing made by FLUX.1 schnell (open model). Cached, so the same
//           word always returns the same picture and costs nothing the second time.
//
// Setup: in the Cloudflare dashboard add a "Workers AI" binding named AI. See README.md.

// Websites allowed to use this worker. Add your own GitHub Pages address here.
const ALLOWED_ORIGINS = [
  'https://aswathy2410.github.io',
  'http://localhost:8000',
];

const TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

const STYLES = {
  colour: 'simple children\'s line drawing of {x}, clean thick black outlines, flat bright colours, ' +
    'no shading, plain white background, centered, single subject, no text, no letters',
  line: 'simple black and white line drawing of {x}, colouring book style, clean thick black outlines, ' +
    'no shading, no colour, plain white background, centered, single subject, no text, no letters',
};

// Never drawn, whatever the language model says (child audience).
const BLOCKED = /\b(kill|killed|killing|gun|guns|knife|knives|blood|bloody|dead|death|die|died|bomb|weapon|shoot|shot|stab|naked|nude|sex|sexy|drug|drugs|murder|suicide|hate|porn)\b/i;

const SMALL_WORDS = new Set(['a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'to', 'of',
  'and', 'or', 'but', 'do', 'does', 'did', 'has', 'have', 'had', 'will', 'would', 'can', 'could',
  'in', 'on', 'at', 'for', 'with', 'by', 'from', 'it', 'its', 'this', 'that', 'my', 'your', 'i', 'you']);

const SYSTEM = `You help children who use AAC (picture communication).
Split the user's sentence into its words, in order, keeping every word exactly as typed.
For each word decide if it can be shown as a simple picture.
- Things, people, animals, actions and feelings get a picture.
- Grammar words (a, the, is, are, to, of, and, in, on, it, I, you, my...) get no picture.
For a picture word, write "draw": a short, concrete, child-friendly description of ONE thing to draw.
Actions use a child doing it ("a child running"). Feelings use a child's face ("a child's happy face").
"he" is "a boy", "she" is "a girl", "we" and "they" are "a group of children".
Never describe anything violent, scary or adult; use null instead.
Reply with ONLY a JSON array like:
[{"word":"A","draw":null},{"word":"boy","draw":"a boy"},{"word":"is","draw":null},{"word":"running","draw":"a child running"}]`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return json({ error: 'Origin not allowed' }, 403, cors);

    try {
      if (url.pathname === '/understand' && request.method === 'POST') {
        const { sentence } = await request.json();
        return json({ items: await understand(String(sentence || '').slice(0, 200), env) }, 200, cors);
      }
      if (url.pathname === '/picture' && request.method === 'GET') {
        return await picture(url, env, ctx, cors);
      }
      return json({ ok: true, service: 'say-it-in-pictures' }, 200, cors);
    } catch (err) {
      const busy = /limit|quota|capacity|429/i.test(String(err?.message));
      return json({ error: busy ? 'busy' : 'failed', detail: String(err?.message || err) }, busy ? 429 : 500, cors);
    }
  },
};

/** Sentence -> [{word, draw}] using the language model, with a simple fallback. */
export async function understand(sentence, env) {
  const words = sentence.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) || [];
  if (!words.length) return [];
  let items = null;
  try {
    const out = await env.AI.run(TEXT_MODEL, {
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: sentence }],
      max_tokens: 600,
      temperature: 0,
    });
    items = parseItems(out?.response);
  } catch { /* use the fallback below */ }
  if (!items || !items.length) items = words.map((w) => ({ word: w, draw: SMALL_WORDS.has(w.toLowerCase()) ? null : w.toLowerCase() }));
  return items.map(({ word, draw }) => ({
    word: String(word).slice(0, 40),
    draw: draw && !BLOCKED.test(draw) && !BLOCKED.test(word) ? String(draw).slice(0, 120) : null,
  }));
}

/** Pull the JSON array out of the model's reply (it sometimes adds words around it). */
export function parseItems(text) {
  if (Array.isArray(text)) return clean(text);
  if (typeof text !== 'string') return null;
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try { return clean(JSON.parse(text.slice(start, end + 1))); } catch { return null; }
}
const clean = (arr) => arr
  .filter((x) => x && typeof x.word === 'string' && x.word.trim())
  .map((x) => ({ word: x.word.trim(), draw: typeof x.draw === 'string' && x.draw.trim() ? x.draw.trim() : null }));

/** One picture. Same description + style -> same picture (seed + cache). */
async function picture(url, env, ctx, cors) {
  const draw = (url.searchParams.get('draw') || '').trim().toLowerCase().slice(0, 120);
  const style = url.searchParams.get('style') === 'line' ? 'line' : 'colour';
  if (!draw || BLOCKED.test(draw)) return json({ error: 'nothing to draw' }, 400, cors);

  const cacheKey = new Request(`https://cache.say-it-in-pictures/v1/${style}/${encodeURIComponent(draw)}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return withHeaders(hit, cors);

  const result = await env.AI.run(IMAGE_MODEL, {
    prompt: STYLES[style].replace('{x}', draw),
    steps: 4,
    seed: seedFor(`${style}|${draw}`),
  });
  const bytes = Uint8Array.from(atob(result.image), (c) => c.charCodeAt(0));
  const res = new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return withHeaders(res, cors);
}

export function seedFor(text) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 2147483647;
}

function withHeaders(res, extra) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  return r;
}

function json(body, status, cors) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });
}
