// app.js — the page: sentence in, AI pictures out.
import { sentenceToItems, seedFor } from './text.js';
import { checkSupport, isDownloaded, loadModel, generate, deleteModel, TOTAL_MB } from './imagegen.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
const input = $('text');
const go = $('go');
const strip = $('strip');
const status = $('status');
const panel = $('model');
const progress = $('progress');
const bar = $('bar');
const barText = $('barText');

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const variants = store.get('sip:variants', {}); // subject -> how many times "Try another" was used

let ready = false;
let loading = null;
let run = 0;
const urls = [];

// ---------- start-up: can this browser do it? ----------
const support = await checkSupport();
if (!support.ok) {
  panel.hidden = false;
  panel.className = 'panel warn';
  panel.replaceChildren(
    el('h2', { textContent: 'This browser can’t run the AI model' }),
    el('p', { textContent: 'The pictures are drawn by an AI model that runs on your own computer using WebGPU. Please open this page in Chrome or Edge on a laptop or desktop computer.' }),
  );
  go.disabled = true;
} else if (await isDownloaded()) {
  startModel(); // already saved in this browser: start quietly
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || !support.ok) return;
  if (!ready && !loading && !(await isDownloaded())) { askToDownload(text); return; }
  convert(text);
});
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { input.value = c.textContent; form.requestSubmit(); }));

function askToDownload(text) {
  panel.hidden = false;
  panel.className = 'panel';
  const yes = el('button', { type: 'button', className: 'primary', textContent: `Download AI model (${(TOTAL_MB / 1024).toFixed(1)} GB)` });
  yes.addEventListener('click', () => convert(text));
  panel.replaceChildren(
    el('h2', { textContent: 'One-time download' }),
    el('p', { textContent: 'The first time, your browser downloads the image model. It is saved on this computer, so next time the pictures start straight away. Nothing you type leaves your computer.' }),
    yes,
  );
}

function startModel() {
  if (loading) return loading;
  panel.hidden = false;
  panel.className = 'panel';
  panel.replaceChildren(el('h2', { textContent: 'Getting the AI model ready…' }), progress);
  progress.hidden = false;
  loading = loadModel(({ stage, loadedMB, totalMB }) => {
    const pct = Math.min(100, (loadedMB / totalMB) * 100);
    bar.style.width = `${pct}%`;
    bar.parentElement.setAttribute('aria-valuenow', Math.round(pct));
    barText.textContent = stage === 'download'
      ? `Downloading ${(loadedMB / 1024).toFixed(2)} of ${(totalMB / 1024).toFixed(1)} GB`
      : 'Starting the model on your graphics card…';
  }).then(() => {
    ready = true;
    panel.hidden = true;
  }).catch((err) => {
    loading = null;
    panel.className = 'panel warn';
    panel.replaceChildren(
      el('h2', { textContent: 'The AI model could not start' }),
      el('p', { textContent: `${err.message || err}. Check the internet connection and that the computer has enough free memory, then try again.` }),
    );
    throw err;
  });
  return loading;
}

// ---------- sentence -> pictures ----------
async function convert(text) {
  const myRun = ++run;
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const items = sentenceToItems(text, window.nlp);
  strip.replaceChildren(...items.map(card));
  status.textContent = '';
  if (!items.some((i) => i.kind === 'picture')) return;

  try { await startModel(); } catch { return; }
  if (myRun !== run) return;

  const t0 = performance.now();
  let drawn = 0;
  for (const it of items) {
    if (it.kind !== 'picture') continue;
    if (myRun !== run) return;
    await draw(it);
    drawn++;
  }
  const s = ((performance.now() - t0) / 1000).toFixed(1);
  status.textContent = `${drawn} picture${drawn === 1 ? '' : 's'} drawn on your computer in ${s} s.`;
}

async function draw(it) {
  const pic = it.el.querySelector('.pic');
  pic.replaceChildren(el('div', { className: 'loading', role: 'img', ariaLabel: `Drawing ${it.label}` }));
  try {
    const n = variants[it.subject] || 0;
    const blob = await generate(it.prompt, seedFor(it.subject) + n * 7919);
    const url = URL.createObjectURL(blob);
    urls.push(url);
    pic.replaceChildren(el('img', { src: url, alt: `${it.label}: ${it.subject}` }));
  } catch (err) {
    console.error(err);
    pic.replaceChildren(el('div', { className: 'none', textContent: 'Could not draw this one' }));
  }
}

function card(it) {
  const c = el('figure', { className: `card ${it.kind}` });
  if (it.kind === 'word') {
    c.append(el('div', { className: 'word', textContent: it.label }));
  } else {
    const pic = el('button', { type: 'button', className: 'pic', title: `Say "${it.label}"` });
    pic.setAttribute('aria-label', `Say ${it.label}`);
    pic.append(el('div', { className: 'loading' }));
    pic.addEventListener('click', () => speak(it.label));
    const again = el('button', { type: 'button', className: 'again', textContent: 'Try another' });
    again.addEventListener('click', async () => {
      if (!ready) return;
      variants[it.subject] = (variants[it.subject] || 0) + 1;
      store.set('sip:variants', variants);
      await draw(it);
    });
    c.append(pic, el('figcaption', { textContent: it.label }), again);
  }
  it.el = c;
  return c;
}

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB';
  u.rate = 0.85;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

$('forget').addEventListener('click', async () => {
  await deleteModel();
  $('forget').textContent = 'Removed. It will download again next time.';
  $('forget').disabled = true;
});
