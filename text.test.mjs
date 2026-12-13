import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, expandContraction, lemmaCandidates, textToItems } from './text.js';

const visible = (text) => textToItems(text).filter((i) => !i.small);

test('a boy is running -> boy, run', () => {
  const items = visible('A boy is running');
  assert.deepEqual(items.map((i) => i.label), ['boy', 'running']);
  assert.ok(items[1].candidates.includes('run'));
});

test('small words are kept but flagged', () => {
  const all = textToItems('The cat is on the mat');
  assert.deepEqual(all.filter((i) => i.small).map((i) => i.label), ['the', 'is', 'the']);
});

test('quoted text stays one picture', () => {
  assert.deepEqual(tokenize('I like "fire truck" a lot'), [
    { text: 'i' }, { text: 'like' }, { text: 'fire truck', quoted: true }, { text: 'a' }, { text: 'lot' },
  ]);
});

test('known phrases are joined', () => {
  assert.deepEqual(visible('I want ice cream').map((i) => i.label), ['I', 'want', 'ice cream']);
  assert.deepEqual(visible('Time to brush your teeth').map((i) => i.key).slice(-2), ['your', 'teeth']);
  assert.deepEqual(visible('brushing teeth now').map((i) => i.key)[0], 'brush teeth');
});

test('contractions', () => {
  assert.deepEqual(expandContraction("don't"), ['do', 'not']);
  assert.deepEqual(expandContraction('can’t'.replace('’', "'")), ['can', 'not']);
  assert.deepEqual(expandContraction("she's"), ['she', 'is']);
  assert.deepEqual(expandContraction("mum's"), ['mum']);
  assert.deepEqual(visible("I don't want it").map((i) => i.label), ['I', 'not', 'want', 'it']);
});

test('lemma guesses', () => {
  const first = (w) => lemmaCandidates(w).filter((c) => c !== w)[0];
  assert.equal(first('running'), 'run');
  assert.equal(first('swimming'), 'swim');
  assert.equal(first('making'), 'make');
  assert.equal(first('dancing'), 'dance');
  assert.equal(first('eating'), 'eat');
  assert.equal(first('jumped'), 'jump');
  assert.equal(first('liked'), 'like');
  assert.equal(first('cried'), 'cry');
  assert.equal(first('apples'), 'apple');
  assert.equal(first('boxes'), 'box');
  assert.equal(first('babies'), 'baby');
  assert.equal(first('went'), 'go');
  assert.equal(first('children'), 'child');
  assert.deepEqual(lemmaCandidates('morning'), ['morning']);
  assert.deepEqual(lemmaCandidates('bus'), ['bus']);
});

test('typed word is always tried (catches adjectives like tired)', () => {
  assert.equal(lemmaCandidates('tired')[0], 'tired');
});

test('other languages pass words through', () => {
  assert.deepEqual(textToItems('Pojken springer', 'sv').map((i) => i.candidates), [['pojken'], ['springer']]);
});
