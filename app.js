// app.js — the page: reads the sentence, looks up pictures, draws the strip, reads aloud.
import { textToItems } from './text.js';
import { findPictograms, alternatives, imageUrl } from './arasaac.js';

const $ = (id) => document.getElementById(id);
const form = $('composer');
const input = $('text');
const strip = $('strip');
const status = $('status');
const playBtn = $('play');

const VOICE_LANG = { en: 'en-GB', sv: 'sv-SE', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL', pl: 'pl-PL' };

// ---------- small storage helpers (storage can be missing or blocked) ----------
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } },
  del(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
};

const defaults = { lang: guessLang(), size: 'm', small: false, colours: true, labels: true, upper: false };
const settings = { ...defaults, ...store.get('sip:settings', {}) };
const picks = store.get('sip:picks', {});  // "lang:term" -> pictogram id the user chose
const terms = store.get('sip:terms', {});  // "lang:word" -> search word the user typed instead

function guessLang() {
  const l = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return VOICE_LANG[l] ? l : 'en';
}

// ---------- settings UI ----------
function applySettings() {
  const b = document.body.classList;
  ['s', 'm', 'l', 'xl'].forEach((s) => b.toggle(`size-${s}`, settings.size === s));
  b.toggle('colours', settings.colours);
  b.toggle('labels', settings.labels);
  b.toggle('upper', settings.upper);
  document.documentElement.lang = settings.lang;
  store.set('sip:settings', settings);
}

$('lang').value = settings.lang;
$('size').value = settings.size;
$('small').checked = settings.small;
$('colours').checked = settings.colours;
$('labels').checked = settings.labels;
$('upper').checked = settings.upper;
applySettings();

$('lang').addEventListener('change', (e) => { settings.lang = e.target.value; applySettings(); rerun(); });
$('size').addEventListener('change', (e) => { settings.size = e.target.value; applySettings(); });
$('small').addEventListener('change', (e) => { settings.small = e.target.checked; applySettings(); rerun(); });
$('colours').addEventListener('change', (e) => { settings.colours = e.target.checked; applySettings(); });
$('labels').addEventListener('change', (e) => { settings.labels = e.target.checked; applySettings(); });
$('upper').addEventListener('change', (e) => { settings.upper = e.target.checked; applySettings(); });
$('reset').addEventListener('click', () => {
  for (const k of Object.keys(picks)) delete picks[k];
  for (const k of Object.keys(terms)) delete terms[k];
  store.del('sip:picks'); store.del('sip:terms');
  status.textContent = 'Your picture choices were cleared.';
  rerun();
});

// ---------- building the strip ----------
let items = [];
let run = 0; // increases on every new sentence so late answers from old sentences are ignored

form.addEventListener('submit', (e) => { e.preventDefault(); show(input.value); });
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { input.value = c.textContent; show(c.textContent); }));

function rerun() { if (input.value.trim()) show(input.value); }

async function show(text) {
  stopReading();
  const myRun = ++run;
  const all = textToItems(text, settings.lang);
  items = settings.small ? all : all.filter((i) => !i.small);
  strip.replaceChildren(...items.map((it, i) => { it.el = cardShell(i); return it.el; }));
  $('stripTools').hidden = items.length === 0;
  playBtn.disabled = items.length === 0;
  status.textContent = items.length ? '' : 'Type a sentence above to see it in pictures.';
  updateUrl(text);
  if (!items.length) return;

  let failed = false;
  await Promise.all(items.map(async (it, i) => {
    try { await resolve(it); } catch { failed = true; it.options = null; }
    if (myRun === run) drawCard(i);
  }));
  if (myRun !== run) return;
  const missing = items.filter((i) => !i.options?.length).length;
  status.textContent = failed
    ? 'Could not reach the picture library. Check the internet connection and try again.'
    : missing ? `${missing} word${missing > 1 ? 's' : ''} had no picture. Use Change to try another word.` : '';
}

async function resolve(it) {
  const override = terms[`${settings.lang}:${it.key}`];
  const found = await findPictograms(override ? [override] : it.candidates, settings.lang);
  if (!found) { it.options = []; it.term = override || it.candidates[0]; return; }
  it.term = found.term;
  it.options = found.results;
  it.expanded = false;
  const chosen = picks[`${settings.lang}:${found.term}`];
  let idx = chosen ? it.options.findIndex((o) => o.id === chosen) : 0;
  if (idx < 0) { it.options.unshift({ id: chosen, type: it.options[0].type, keyword: found.term }); idx = 0; }
  it.idx = idx;
}

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

function cardShell(i) {
  const card = el('figure', { className: 'card' });
  card.dataset.i = i;
  card.append(el('div', { className: 'pic' }, el('div', { className: 'loading', role: 'img', ariaLabel: 'Loading' })));
  card.append(el('figcaption', { textContent: items[i].label }));
  if (items[i].small) card.classList.add('small-word');
  return card;
}

function drawCard(i) {
  const it = items[i];
  const card = it.el;
  const opt = it.options?.[it.idx];
  card.className = 'card' + (it.small ? ' small-word' : '') + (opt ? ` t-${opt.type}` : '');

  const pic = el('button', { type: 'button', className: 'pic', title: `Say "${it.label}"` });
  pic.setAttribute('aria-label', `Say ${it.label}`);
  pic.append(opt
    ? el('img', { src: imageUrl(opt.id, 500), alt: it.label, loading: 'lazy', decoding: 'async' })
    : el('div', { className: 'none', textContent: 'No picture found' }));
  pic.addEventListener('click', () => speak(it.label));

  const another = el('button', { type: 'button', textContent: 'Another' });
  another.disabled = !opt;
  another.addEventListener('click', () => nextPicture(i));
  const change = el('button', { type: 'button', textContent: 'Change' });
  change.addEventListener('click', () => editWord(i));

  card.replaceChildren(pic, el('figcaption', { textContent: it.label }), el('div', { className: 'tools' }, another, change));
}

async function nextPicture(i) {
  const it = items[i];
  if (!it.expanded) {
    const current = it.options[it.idx];
    try {
      const more = await alternatives(settings.lang, it.term);
      it.options = [current, ...more.filter((o) => o.id !== current.id)];
      it.idx = 0;
    } catch { /* keep what we have */ }
    it.expanded = true;
  }
  if (it.options.length < 2) { status.textContent = `Only one picture for "${it.label}". Use Change to search for another word.`; return; }
  it.idx = (it.idx + 1) % it.options.length;
  picks[`${settings.lang}:${it.term}`] = it.options[it.idx].id;
  store.set('sip:picks', picks);
  drawCard(i);
}

function editWord(i) {
  const it = items[i];
  const card = it.el;
  const box = el('input', { type: 'text', className: 'edit', value: it.term || it.label });
  box.setAttribute('aria-label', `Search word for ${it.label}`);
  card.querySelector('.tools').replaceWith(box);
  box.focus(); box.select();
  let done = false;
  const commit = async (save) => {
    if (done) return; done = true;
    const v = box.value.trim().toLowerCase();
    if (save && v) {
      if (v === it.candidates[0]) delete terms[`${settings.lang}:${it.key}`];
      else terms[`${settings.lang}:${it.key}`] = v;
      store.set('sip:terms', terms);
      card.querySelector('.pic').replaceChildren(el('div', { className: 'loading' }));
      try { await resolve(it); } catch { it.options = null; }
    }
    drawCard(i);
    const missing = items.filter((x) => !x.options?.length).length;
    status.textContent = missing ? `${missing} word${missing > 1 ? 's' : ''} had no picture. Use Change to try another word.` : '';
  };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(true); if (e.key === 'Escape') commit(false); });
  box.addEventListener('blur', () => commit(true));
}

// ---------- speech ----------
function speak(text) {
  return new Promise((done) => {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE_LANG[settings.lang] || 'en-GB';
    const voice = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith(settings.lang));
    if (voice) u.voice = voice;
    u.rate = 0.85; // a little slower than normal
    const timer = setTimeout(done, 4000); // some browsers never fire onend
    u.onend = u.onerror = () => { clearTimeout(timer); done(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

let reading = false;
async function readAloud() {
  if (reading) { stopReading(); return; }
  reading = true;
  playBtn.lastChild.textContent = ' Stop';
  for (const it of items) {
    if (!reading) break;
    it.el.classList.add('playing');
    it.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    await speak(it.label);
    it.el.classList.remove('playing');
    await new Promise((r) => setTimeout(r, 250));
  }
  stopReading();
}
function stopReading() {
  reading = false;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  items.forEach((it) => it.el?.classList.remove('playing'));
  playBtn.lastChild.textContent = ' Read aloud';
}
playBtn.addEventListener('click', readAloud);

// ---------- print & share ----------
$('print').addEventListener('click', () => window.print());
$('share').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); status.textContent = 'Link copied. Anyone with it sees the same sentence.'; }
  catch { status.textContent = `Copy this link: ${location.href}`; }
});

function updateUrl(text) {
  const u = new URL(location.href);
  if (text.trim()) u.searchParams.set('text', text.trim()); else u.searchParams.delete('text');
  u.searchParams.set('lang', settings.lang);
  history.replaceState(null, '', u);
}

// ---------- start ----------
const params = new URLSearchParams(location.search);
if (params.get('lang') && VOICE_LANG[params.get('lang')]) { settings.lang = params.get('lang'); $('lang').value = settings.lang; applySettings(); }
if (params.get('text')) { input.value = params.get('text'); show(input.value); }
