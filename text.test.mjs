import { test } from 'node:test';
import assert from 'node:assert/strict';
import nlp from 'compromise';
import { sentenceToItems, seedFor } from './text.js';

const view = (s) => sentenceToItems(s, nlp).map((i) => (i.kind === 'picture' ? `[${i.subject}]` : i.label));

test('a boy is running', () => {
  assert.deepEqual(view('A boy is running'), ['A', '[a boy]', 'is', '[a child running]']);
});

test('verbs become actions in base form', () => {
  assert.deepEqual(view('She jumped'), ['[a girl]', '[a child jumping]']);
  assert.deepEqual(view('The dog sleeps'), ['The', '[a dog]', '[a child sleeping in bed]']);
});

test('core words use readable concepts', () => {
  assert.deepEqual(view('I want to eat an apple'), ['I', '[a child reaching out with both hands to get something]', 'to', '[a child eating]', 'an', '[an apple]']);
});

test('feelings, colours and plurals', () => {
  assert.deepEqual(view('The girls are happy'), ['The', '[three girls]', 'are', '[the face of a child looking happy]']);
  assert.ok(view('a red ball').includes('[a red paint splash]'));
});

test('negation', () => {
  const v = view("Mum doesn't like cold water");
  assert.ok(v.includes('[a big red cross]'));
  assert.ok(v.includes('[a hand giving a thumbs up]'));
});

test('blocked words are never drawn', () => {
  const items = sentenceToItems('The man has a gun', nlp);
  assert.equal(items.find((i) => i.label === 'gun').kind, 'word');
});

test('every prompt carries the hidden style and seeds are stable', () => {
  for (const i of sentenceToItems('A boy is running', nlp).filter((x) => x.kind === 'picture')) {
    assert.match(i.prompt, /white background/);
  }
  assert.equal(seedFor('a boy'), seedFor('a boy'));
  assert.notEqual(seedFor('a boy'), seedFor('a girl'));
});
