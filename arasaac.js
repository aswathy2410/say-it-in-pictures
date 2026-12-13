// arasaac.js — tiny client for the free ARASAAC pictogram API (https://arasaac.org).
// No API key needed. Pictograms: Government of Aragón / Sergio Palao, CC BY-NC-SA.

const API = 'https://api.arasaac.org/v1/pictograms';

/** URL of a pictogram image. Sizes available: 300, 500, 2500. */
export const imageUrl = (id, size = 500) =>
  `https://static.arasaac.org/pictograms/${id}/${id}_${size}.png`;

/**
 * ARASAAC keyword "type" -> word class, used for Fitzgerald-key colours.
 * 1 proper noun, 2 common noun, 3 verb, 4 descriptive, 5 social, 6 misc.
 */
export const WORD_CLASS = { 1: 'person', 2: 'noun', 3: 'verb', 4: 'describe', 5: 'social', 6: 'misc' };

const cache = new Map();

/** Make one result small and safe to keep. Pictograms flagged sex/violence are dropped (child audience). */
function slim(term) {
  return (p) => {
    const kws = Array.isArray(p.keywords) ? p.keywords : [];
    const t = term.toLowerCase();
    const kw = kws.find((k) => String(k.keyword || '').toLowerCase() === t)
      || kws.find((k) => String(k.plural || '').toLowerCase() === t)
      || kws[0] || {};
    return { id: Number(p._id), keyword: String(kw.keyword || term), type: WORD_CLASS[kw.type] || 'misc' };
  };
}

async function query(kind, lang, term) {
  const key = `${kind}|${lang}|${term}`;
  if (cache.has(key)) return cache.get(key);
  const p = fetch(`${API}/${lang}/${kind}/${encodeURIComponent(term)}`)
    .then((r) => {
      if (r.status === 404) return []; // ARASAAC answers 404 when nothing matches
      if (!r.ok) throw new Error(`ARASAAC ${r.status}`);
      return r.json();
    })
    .then((list) => (Array.isArray(list) ? list : [])
      .filter((p) => !p.sex && !p.violence)
      .map(slim(term)))
    .catch((err) => { cache.delete(key); throw err; });
  cache.set(key, p);
  return p;
}

/** Exact keyword matches (best quality). */
export const bestSearch = (lang, term) => query('bestsearch', lang, term);
/** Broader text search (more alternatives, less precise). */
export const search = (lang, term) => query('search', lang, term);

/**
 * Try each candidate term in order and return the first that has pictures.
 * Exact matches for all candidates are tried before any broad search.
 * Returns { term, results } or null.
 */
export async function findPictograms(candidates, lang) {
  for (const term of candidates) {
    const r = await bestSearch(lang, term);
    if (r.length) return { term, results: r };
  }
  for (const term of candidates) {
    const r = await search(lang, term);
    if (r.length) return { term, results: r };
  }
  return null;
}

/** Exact + broad results for a term, without duplicates (for "show another picture"). */
export async function alternatives(lang, term) {
  const [a, b] = await Promise.all([bestSearch(lang, term), search(lang, term).catch(() => [])]);
  const seen = new Set();
  return [...a, ...b].filter((p) => (seen.has(p.id) ? false : seen.add(p.id)));
}
