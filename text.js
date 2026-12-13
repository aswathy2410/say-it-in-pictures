// text.js — understands the sentence and decides, word by word, what to draw.
//
// Uses compromise (https://github.com/spencermountain/compromise), a small open-source
// language library, to tag each word (thing, action, describing word, grammar word)
// and find its base form. The function takes `nlp` as an argument so the same code
// runs in the browser and in the Node tests.

/** Style added to every picture prompt. The user never types this. */
export const STYLE =
  'simple flat vector pictogram, AAC communication symbol, clip art icon, thick black outlines, ' +
  'bold flat colours, plain white background, centered, single subject, no text';

// Pronouns that can be drawn. Other pronouns (I, you, it, ...) stay as word tiles.
const PRONOUNS = {
  he: 'a boy', him: 'a boy', she: 'a girl', her: 'a girl',
  we: 'a group of children', us: 'a group of children',
  they: 'a group of people', them: 'a group of people',
};

// Core AAC words whose literal prompt draws badly, with a picture that reads well.
const CONCEPTS = {
  want: 'a child reaching out with both hands to get something',
  like: 'a hand giving a thumbs up',
  love: 'a big red heart',
  help: 'an adult helping a child',
  stop: 'a red stop sign',
  go: 'a child walking forward with a green arrow',
  see: 'a big open eye',
  look: 'a child looking through binoculars',
  hear: 'a child cupping a hand behind an ear',
  listen: 'a child cupping a hand behind an ear',
  think: 'a child thinking with a hand on the chin',
  feel: 'a child with a hand on the chest',
  not: 'a big red cross',
  no: 'a big red cross',
  yes: 'a big green tick',
  more: 'two hands bringing more cookies',
  sleep: 'a child sleeping in bed',
  play: 'a child playing with toy blocks',
  hot: 'a steaming hot cup of tea',
  cold: 'an ice cube with snowflakes',
  big: 'a big elephant',
  small: 'a tiny mouse',
  little: 'a tiny mouse',
};

const EMOTIONS = new Set([
  'happy', 'sad', 'angry', 'scared', 'afraid', 'tired', 'excited', 'surprised', 'sick',
  'hungry', 'thirsty', 'bored', 'calm', 'worried', 'upset', 'proud', 'shy', 'sleepy', 'silly', 'cross',
]);
const COLOURS = new Set(['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink', 'black', 'white', 'brown', 'grey', 'gray']);

// Words we never send to the image model (child audience). They stay as word tiles.
const BLOCKED = new Set([
  'kill', 'killed', 'killing', 'gun', 'guns', 'knife', 'knives', 'blood', 'bloody', 'dead', 'die', 'died',
  'death', 'bomb', 'weapon', 'shoot', 'shot', 'stab', 'naked', 'nude', 'sex', 'sexy', 'drug', 'drugs',
  'murder', 'suicide', 'hate',
]);

// Grammar words: shown as plain word tiles.
const TILE_TAGS = ['Determiner', 'Preposition', 'Conjunction', 'Copula', 'Auxiliary', 'Modal',
  'Possessive', 'Value', 'QuestionWord', 'Adverb', 'ProperNoun', 'Person'];

/**
 * Sentence -> list of items, in order.
 * Each item: { label, kind: 'picture' | 'word', prompt?, subject? }
 *  - label: the word as the user typed it (shown under the picture or on the tile)
 *  - subject: the short description that is drawn, e.g. "a child running"
 *  - prompt: subject + STYLE, the full text sent to the image model
 */
export function sentenceToItems(text, nlp) {
  const clean = String(text ?? '').replace(/[‘’]/g, "'").trim();
  if (!clean) return [];
  const terms = nlp(clean).terms().json();
  const items = [];

  terms.forEach((t, i) => {
    const term = t.terms[0];
    const tags = new Set(term.tags);
    const normal = (term.implicit || term.normal || t.text).toLowerCase().replace(/[^\p{L}\p{N}' -]/gu, '');
    const label = tags.has('Negative') && !t.text ? 'not' : (t.text || term.implicit || normal).replace(/[.,!?;:]+$/, '');
    if (!label) return;

    const subject = describe(normal, tags, terms[i + 1], nlp);
    if (subject && !BLOCKED.has(normal)) items.push({ label, kind: 'picture', subject, prompt: `${subject}, ${STYLE}` });
    else items.push({ label, kind: 'word' });
  });
  return items;
}

/** What to draw for one word, or null for a word tile. */
function describe(word, tags, next, nlp) {
  if (tags.has('Negative')) return CONCEPTS.not;
  if (tags.has('Pronoun')) return PRONOUNS[word] || null;
  if (CONCEPTS[word] && !tags.has('Copula') && !tags.has('Auxiliary')) return CONCEPTS[word];

  if (tags.has('Verb') && !tags.has('Copula') && !tags.has('Auxiliary') && !tags.has('Modal')) {
    const base = nlp(word).verbs().toInfinitive().text() || word;
    if (CONCEPTS[base]) return CONCEPTS[base];
    const ing = nlp(base).verbs().toGerund().text().replace(/^(is|are|am)\s+/, '') || base;
    return `a child ${ing}`;
  }
  if (TILE_TAGS.some((tag) => tags.has(tag))) return null;

  if (tags.has('Adjective')) {
    if (EMOTIONS.has(word)) return `the face of a child looking ${word}`;
    if (COLOURS.has(word)) return an(`${word} paint splash`);
    const nextTags = next ? new Set(next.terms[0].tags) : null;
    if (nextTags?.has('Noun') && !nextTags.has('Pronoun')) {
      const noun = nlp(next.terms[0].normal).nouns().toSingular().text() || next.terms[0].normal;
      return an(`${word} ${noun}`);
    }
    return `something ${word}`;
  }
  if (tags.has('Noun')) {
    if (tags.has('Plural')) return `three ${word}`;
    return an(word);
  }
  return null;
}

const an = (w) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);

/** Same text -> same number. Used as the image seed so a word always gets the same picture. */
export function seedFor(text) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
