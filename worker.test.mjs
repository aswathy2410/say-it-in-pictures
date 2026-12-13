import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseItems, understand, align, lookUp, seedFor, isLimit } from './worker.js';

// Fake Wikipedia.
const WIKI = {
  magnet: { type: 'standard', description: 'Object that produces a magnetic field', extract: 'A magnet is a material or object that produces a magnetic field. This field is invisible.' },
  bat: { type: 'disambiguation', description: 'Topics referred to by the same term', extract: 'Bat may refer to:' },
};
const wikiCalls = [];
globalThis.fetch = async (url) => {
  wikiCalls.push(String(url));
  const word = decodeURIComponent(String(url).split('/').pop());
  const page = WIKI[word];
  return page ? new Response(JSON.stringify(page), { status: 200 }) : new Response('{}', { status: 404 });
};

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
  assert.deepEqual(items, [{ word: 'The', draw: null, type: null }, { word: 'cat', draw: 'cat', type: 'thing' }, { word: 'sleeps', draw: 'a child sleeping in bed', type: 'action' }]);
});

test('blocked words are never drawn', async () => {
  const items = await understand('he has a gun', { AI: { run: async () => ({ response: '[{"word":"gun","draw":"a gun"}]' }) } });
  assert.equal(items.find((i) => i.word === 'gun').draw, null);
  const res = await worker.fetch(req('/picture?draw=a%20gun'), env, ctx);
  assert.equal(res.status, 400);
});

test('picture: generated once, then served from cache', async () => {
  calls.length = 0;
  const a = await worker.fetch(req('/picture?draw=a%20boy&style=line'), env, ctx);
  assert.equal(a.headers.get('Content-Type'), 'image/jpeg');
  assert.match(new TextDecoder().decode(await a.arrayBuffer()), /AAC communication sy/);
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
  assert.deepEqual(parseItems('[{"word":"cat","draw":" a cat ","type":"thing"},{"word":"x","draw":"y","type":"weird"}]'), [{ word: 'cat', draw: 'a cat', type: 'thing' }, { word: 'x', draw: 'y', type: null }]);
  assert.equal(seedFor('x'), seedFor('x'));
});

test('a question is split, never answered', async () => {
  const answering = { AI: { run: async () => ({ response: '[{"word":"My","draw":"a child pointing at themselves"},{"word":"name","draw":"a name tag"},{"word":"is","draw":null},{"word":"Claude","draw":"a robot"}]' }) } };
  const items = await understand('What is your name?', answering);
  assert.deepEqual(items.map((i) => i.word), ['What', 'is', 'your', 'name']);
  assert.equal(items[0].draw, 'a big question mark');
  assert.equal(items[1].draw, null);
  assert.ok(!items.some((i) => /robot/.test(i.draw || '')));
});

test('core words get pictures even when the model skips them', () => {
  const skipped = [{ word: 'let', draw: null }, { word: 'us', draw: null }, { word: 'go', draw: null }, { word: 'to', draw: null }, { word: 'playground', draw: 'a playground' }];
  const items = align(['let', 'us', 'go', 'to', 'playground'], skipped);
  assert.deepEqual(items.map((i) => i.draw), [null, 'a group of children', 'a child walking forward', null, 'a playground']);
});

test('grammar words stay words even if the model draws them; numbers become counted balls', () => {
  const items = align(['It', 'is', 'going', 'to', 'rain', 'and', '3'], [{ word: 'It', draw: 'x' }, { word: 'is', draw: 'something odd' }]);
  assert.deepEqual(items.map((i) => i.draw), [null, null, 'a child walking forward', null, 'rain', null, 'three red balls in a row']);
});

test('object words are looked up online and the facts reach the language model', async () => {
  let seen = '';
  const env2 = { AI: { run: async (m, input) => { seen = input.messages.at(-1).content; return { response: '[{"word":"where","draw":"a big question mark"},{"word":"is","draw":null},{"word":"the","draw":null},{"word":"magnet","draw":"a red and silver horseshoe magnet picking up paper clips"}]' }; } } };
  const items = await understand('where is the magnet', env2);
  assert.match(seen, /Facts looked up online:\n- magnet: Object that produces a magnetic field\. A magnet is a material/);
  assert.ok(!/- where:|- the:/.test(seen), 'core and small words are not looked up');
  assert.equal(items.at(-1).draw, 'a red and silver horseshoe magnet picking up paper clips');
});

test('look-up skips words with many meanings and missing pages', async () => {
  assert.equal(await lookUp('bat'), null);
  assert.equal(await lookUp('zorbleflop'), null);
  assert.equal((await lookUp('magnet')).word, 'magnet');
});

test('the same sentence is only worked out once', async () => {
  let n = 0;
  const env3 = { AI: { run: async (m) => { if (m.includes('llama')) n++; return { response: '[{"word":"red","draw":"a red apple"},{"word":"ball","draw":"a ball"}]' }; } } };
  const body = JSON.stringify({ sentence: 'The   red ball' });
  await worker.fetch(req('/understand', { method: 'POST', body }), env3, ctx);
  const again = await worker.fetch(req('/understand', { method: 'POST', body: JSON.stringify({ sentence: 'the red ball' }) }), env3, ctx);
  assert.equal(again.status, 200);
  assert.equal(n, 1);
});

test('every picture gets a Fitzgerald colour type', () => {
  const items = align(['Where', 'is', 'my', 'happy', 'dog', 'going', 'please', '3'],
    [{ word: 'dog', draw: 'a brown dog', type: 'thing' }]);
  assert.deepEqual(items.map((i) => i.type), ['question', null, 'person', 'describe', 'thing', 'action', 'social', 'describe']);
});

test('drawings use the AAC symbol look', async () => {
  let prompt = '';
  const env4 = { AI: { run: async (m, input) => { prompt = input.prompt; return { image: btoa('x') }; } } };
  await worker.fetch(req('/picture?draw=a%20red%20bus&style=colour'), env4, ctx);
  assert.match(prompt, /^AAC communication symbol of a red bus\. flat 2D pictogram, bold even black outlines/);
  assert.match(prompt, /no background scene/);
});

test('English only: other alphabets and letters are refused', async () => {
  for (const sentence of ['Pojken springer på gården', 'Где мой кот', 'café']) {
    const res = await worker.fetch(req('/understand', { method: 'POST', body: JSON.stringify({ sentence }) }), env, ctx);
    assert.equal(res.status, 400, sentence);
    assert.equal((await res.json()).error, 'english-only');
  }
  const ok = await worker.fetch(req('/understand', { method: 'POST', body: JSON.stringify({ sentence: "Where's my dog & cat? It's 3 o'clock!" }) }), env, ctx);
  assert.equal(ok.status, 200);
});

test('words the model marks as not English stay as word tiles', () => {
  const items = align(['the', 'hund', 'is', 'happy'], [{ word: 'hund', draw: null }, { word: 'happy', draw: "a child's smiling face", type: 'describe' }]);
  assert.deepEqual(items.map((i) => i.draw), [null, null, null, "a child's smiling face"]);
});

test('daily free limit: the app is told "busy" and nothing is saved', async () => {
  const limited = { AI: { run: async () => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); } } };
  assert.ok(isLimit(new Error('4006: you have used up your daily free allocation')));
  const body = JSON.stringify({ sentence: 'A cow eats grass' });
  const res = await worker.fetch(req('/understand', { method: 'POST', body }), limited, ctx);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'busy');
  const pic = await worker.fetch(req('/picture?draw=a%20cow&style=line'), limited, ctx);
  assert.equal(pic.status, 429);
});

test('a backup answer (AI gave nothing usable) is not saved', async () => {
  let n = 0;
  const empty = { AI: { run: async () => { n++; return { response: 'sorry' }; } } };
  const body = JSON.stringify({ sentence: 'A blue kite flies' });
  await worker.fetch(req('/understand', { method: 'POST', body }), empty, ctx);
  await worker.fetch(req('/understand', { method: 'POST', body }), empty, ctx);
  assert.equal(n, 2);
});
