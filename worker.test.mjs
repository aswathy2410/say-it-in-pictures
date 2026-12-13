import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseItems, understand, seedFor } from './worker.js';

// Minimal stand-ins for the Cloudflare runtime.
const store = new Map();
globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } } };
const ctx = { waitUntil: (p) => p };
const calls = [];
const env = {
  AI: {
    run: async (model, input) => {
      calls.push(model);
      if (model.includes('llama')) {
        return { response: 'Here you go:\n[{"word":"A","draw":null},{"word":"boy","draw":"a boy"},{"word":"is","draw":null},{"word":"running","draw":"a child running"}]' };
      }
      return { image: btoa('JPEGDATA:' + input.prompt.slice(0, 20)) };
    },
  },
};
const ORIGIN = 'https://aswathy2410.github.io';
const req = (path, init = {}) => new Request(`https://w.example${path}`, { ...init, headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(init.headers || {}) } });

test('understand: model reply with extra text is parsed', async () => {
  const res = await worker.fetch(req('/understand', { method: 'POST', body: JSON.stringify({ sentence: 'A boy is running' }) }), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const { items } = await res.json();
  assert.deepEqual(items.map((i) => i.draw), [null, 'a boy', null, 'a child running']);
});

test('understand: falls back when the model fails', async () => {
  const items = await understand('The cat sleeps', { AI: { run: async () => { throw new Error('down'); } } });
  assert.deepEqual(items, [{ word: 'The', draw: null }, { word: 'cat', draw: 'cat' }, { word: 'sleeps', draw: 'sleeps' }]);
});

test('blocked words are never drawn', async () => {
  const items = await understand('he has a gun', { AI: { run: async () => ({ response: '[{"word":"gun","draw":"a gun"}]' }) } });
  assert.equal(items[0].draw, null);
  const res = await worker.fetch(req('/picture?draw=a%20gun'), env, ctx);
  assert.equal(res.status, 400);
});

test('picture: generated once, then served from cache', async () => {
  calls.length = 0;
  const a = await worker.fetch(req('/picture?draw=a%20boy&style=line'), env, ctx);
  assert.equal(a.headers.get('Content-Type'), 'image/jpeg');
  assert.match(new TextDecoder().decode(await a.arrayBuffer()), /simple black and wh/);
  const b = await worker.fetch(req('/picture?draw=A%20Boy&style=line'), env, ctx);
  assert.equal(b.status, 200);
  assert.equal(calls.filter((m) => m.includes('flux')).length, 1);
});

test('other websites are refused', async () => {
  const res = await worker.fetch(new Request('https://w.example/understand', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' }), env, ctx);
  assert.equal(res.status, 403);
});

test('parseItems and seeds', () => {
  assert.equal(parseItems('no json here'), null);
  assert.deepEqual(parseItems('[{"word":"cat","draw":" a cat "}]'), [{ word: 'cat', draw: 'a cat' }]);
  assert.equal(seedFor('x'), seedFor('x'));
});
