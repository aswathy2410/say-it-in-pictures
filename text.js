// text.js — turns typed text into a list of words to show as pictures.
// Pure functions only (no DOM, no network) so they can be unit-tested with `node --test`.

// "Small words" carry grammar but little meaning for a picture strip.
// They are hidden by default (the user can switch them on).
export const SMALL_WORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'do', 'does', 'did', 'has', 'have', 'had',
]);

// Common multi-word ideas that have ONE pictogram. Matched before single words.
// Users can also force a phrase by wrapping it in quotes: I like "fire truck".
export const PHRASES = new Set([
  'ice cream', 'thank you', 'good morning', 'good night', 'good afternoon',
  'brush teeth', 'wash hands', 'go to bed', 'get dressed', 'go to sleep',
  'swimming pool', 'fire truck', 'fire engine', 'teddy bear', 'living room',
  'bus stop', 'birthday cake', 'french fries', 'hot dog', 'high five',
  'toilet paper', 'orange juice', 'apple juice', 'post office', 'police car',
  'washing machine', 'see you', 'excuse me', 'all done', 'lie down',
  'sit down', 'stand up', 'wake up', 'turn off', 'turn on', 'come here',
]);

// Irregular English forms -> base word that ARASAAC indexes.
export const IRREGULAR = {
  is: 'be', am: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
  has: 'have', had: 'have', does: 'do', did: 'do', done: 'do',
  went: 'go', gone: 'go', goes: 'go', ran: 'run', ate: 'eat', eaten: 'eat',
  saw: 'see', seen: 'see', came: 'come', made: 'make', took: 'take', taken: 'take',
  gave: 'give', given: 'give', got: 'get', said: 'say', sat: 'sit', slept: 'sleep',
  drank: 'drink', drunk: 'drink', swam: 'swim', wrote: 'write', written: 'write',
  fell: 'fall', fallen: 'fall', felt: 'feel', bought: 'buy', brought: 'bring',
  thought: 'think', told: 'tell', knew: 'know', known: 'know', threw: 'throw',
  flew: 'fly', drew: 'draw', drawn: 'draw', sang: 'sing', sung: 'sing', won: 'win',
  lost: 'lose', began: 'begin', broke: 'break', broken: 'break', rode: 'ride',
  hid: 'hide', hidden: 'hide', built: 'build', kept: 'keep', left: 'leave',
  met: 'meet', paid: 'pay', sold: 'sell', sent: 'send', spent: 'spend',
  stood: 'stand', woke: 'wake', wore: 'wear', held: 'hold', heard: 'hear',
  found: 'find', caught: 'catch', taught: 'teach', fought: 'fight',
  lying: 'lie', dying: 'die', tying: 'tie', children: 'child', men: 'man',
  women: 'woman', feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose',
};

// Words that end in -ing / -ed / -s but are already base words.
const KEEP = new Set([
  'thing', 'something', 'nothing', 'anything', 'everything', 'morning', 'evening',
  'ring', 'king', 'sing', 'bring', 'spring', 'swing', 'wing', 'string', 'ceiling',
  'building', 'wedding', 'pudding', 'bed', 'red', 'shed', 'sled', 'need', 'feed',
  'seed', 'speed', 'bus', 'yes', 'this', 'his', 'is', 'was', 'has', 'does', 'glass',
  'dress', 'grass', 'class', 'kiss', 'boss', 'gas', 'plus', 'always', 'news',
  'scissors', 'trousers', 'pants', 'shorts', 'glasses', 'clothes', 'sometimes',
]);

const PRONOUN_IS = new Set(['he', 'she', 'it', 'that', 'what', 'there', 'who', 'here', 'where']);

/** Normalise quotes/apostrophes so the rest of the code sees plain ASCII ones. */
export function normalise(text) {
  return String(text ?? '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”„]/g, '"');
}

/** Split text into raw pieces. A "quoted phrase" stays together as one piece. */
export function tokenize(text) {
  const out = [];
  const re = /"([^"]+)"|[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu;
  for (const m of normalise(text).matchAll(re)) {
    if (m[1]) {
      const t = m[1].trim().toLowerCase();
      if (t) out.push({ text: t, quoted: true });
    } else {
      out.push({ text: m[0].toLowerCase() });
    }
  }
  return out;
}

/** English contractions -> separate words ("don't" -> do, not). */
export function expandContraction(word) {
  const w = word.toLowerCase();
  const special = { "can't": ['can', 'not'], cannot: ['can', 'not'], "won't": ['will', 'not'], "let's": ['let', 'us'], "i'm": ['i', 'am'] };
  if (special[w]) return special[w];
  let m;
  if ((m = w.match(/^(.+)n't$/))) return [m[1], 'not'];
  if ((m = w.match(/^(.+)'re$/))) return [m[1], 'are'];
  if ((m = w.match(/^(.+)'ll$/))) return [m[1], 'will'];
  if ((m = w.match(/^(.+)'ve$/))) return [m[1], 'have'];
  if ((m = w.match(/^(.+)'d$/))) return [m[1], 'would'];
  if ((m = w.match(/^(.+)'s$/))) return PRONOUN_IS.has(m[1]) ? [m[1], 'is'] : [m[1]]; // possessive: mum's -> mum
  if ((m = w.match(/^(.+)'$/))) return [m[1]];
  return [w];
}

const CVC = /[^aeiou][aeiou][^aeiouwxy]$/; // hop, rid, mak, clos -> probably needs an "e"
const SOFT_END = /[^aeiou][cvu]$/;          // danc, solv, argu -> probably needs an "e"
const DOUBLE = /([b-df-hj-np-tv-z])\1$/;    // runn, stopp -> undouble

/**
 * Ordered guesses for the dictionary form of a word.
 * The app tries them one by one until ARASAAC finds a picture, so a wrong
 * guess only costs one extra lookup.
 */
export function lemmaCandidates(word, lang = 'en') {
  const w = word.toLowerCase();
  const out = [];
  const add = (x) => { if (x && x.length >= 1 && !out.includes(x)) out.push(x); };
  if (lang !== 'en') { add(w); return out; }

  if (IRREGULAR[w]) add(IRREGULAR[w]);
  add(w); // the word as typed (catches "tired", "morning", "excited"...)
  if (KEEP.has(w) || w.includes(' ')) return out;

  const withE = (s) => {
    if (DOUBLE.test(s) && !/(ll|ss|ff|zz)$/.test(s)) { add(s.slice(0, -1)); add(s); return; }
    if (CVC.test(s) || SOFT_END.test(s) || s.length <= 2) { add(s + 'e'); add(s); } else { add(s); add(s + 'e'); }
  };

  if (w.length > 4 && w.endsWith('ing')) withE(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith('ied')) add(w.slice(0, -3) + 'y');
  else if (w.length > 4 && w.endsWith('ed')) withE(w.slice(0, -2));
  else if (w.length > 3 && w.endsWith('ies')) add(w.slice(0, -3) + 'y');
  else if (w.length > 3 && /(ches|shes|sses|xes|zes|oes)$/.test(w)) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) add(w.slice(0, -1));
  return out;
}

/**
 * Full pipeline: text -> list of items to look up.
 * Each item: { label, key, candidates, small }
 *  - label: what is printed under the picture
 *  - key: stable id for remembering the user's chosen picture
 *  - candidates: ordered search terms
 *  - small: true for grammar words (hidden unless "show small words" is on)
 */
export function textToItems(text, lang = 'en') {
  const pieces = tokenize(text);
  const words = [];
  for (const p of pieces) {
    if (p.quoted) { words.push({ text: p.text, quoted: true }); continue; }
    const parts = lang === 'en' ? expandContraction(p.text) : [p.text];
    for (const part of parts) words.push({ text: part });
  }

  const items = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.quoted) { items.push(makeItem(w.text, lang, false)); continue; }

    // Try 3- and 2-word phrases (on typed words and on their base forms).
    let matched = false;
    if (lang === 'en') {
      for (const n of [3, 2]) {
        if (i + n > words.length || words.slice(i, i + n).some((x) => x.quoted)) continue;
        const slice = words.slice(i, i + n).map((x) => x.text);
        const typed = slice.join(' ');
        const forms = slice.map((x) => new Set([x, ...lemmaCandidates(x, lang)]));
        const hit = PHRASES.has(typed) ? typed : [...PHRASES].find((ph) => {
          const pw = ph.split(' ');
          return pw.length === n && pw.every((p, j) => forms[j].has(p));
        });
        if (hit) {
          items.push({ label: typed, key: hit, candidates: [hit], small: false });
          i += n - 1; matched = true; break;
        }
      }
    }
    if (!matched) items.push(makeItem(w.text, lang, lang === 'en' && SMALL_WORDS.has(w.text)));
  }
  return items;
}

function makeItem(word, lang, small) {
  const label = word === 'i' ? 'I' : word;
  return { label, key: word, candidates: lemmaCandidates(word, lang), small };
}
