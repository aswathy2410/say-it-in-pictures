// app.js — the phone app: sentence in, AI pictures out.
import { API_URL } from './config.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
const input = $('text');
const go = $('go');
const strip = $('strip');
const status = $('status');
const speakBtn = $('speak');
const api = API_URL.replace(/\/+$/, '');
// English only: every letter must be a-z (same rule as the worker).
const NON_ENGLISH_LETTER = /[^\P{L}A-Za-z]/u; // any letter outside a-z (å, é, ж, あ...)
const isEnglish = (t) => !NON_ENGLISH_LETTER.test(t);

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
// Pictures are always black and white line drawings.
const style = 'line';
let recent = store.get('sip:recent', []);
let items = [];
let run = 0;


// ---------- convert ----------
form.addEventListener('submit', (e) => { e.preventDefault(); convert(input.value); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });

async function convert(text) {
  text = text.trim().replace(/\s+/g, ' ');
  if (!text) { input.focus(); return; }
  if (!api) { say('The app is not connected to its AI yet. Add the worker address in config.js.', true); return; }
  if (!isEnglish(text)) { say('Please type in English, using the letters a to z.', true); input.focus(); return; }
  input.blur();
  if (standalone && screen.orientation?.lock) screen.orientation.lock('landscape').catch(() => {});
  const my = ++run;
  go.disabled = true;
  say('Reading the sentence…');
  strip.replaceChildren();
  speakBtn.hidden = true;
  $('key').hidden = true;
  try {
    const res = await fetch(`${api}/understand`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sentence: text }),
    });
    if (res.status === 400) throw new Error('english');
    if (!res.ok) throw new Error(res.status === 429 ? 'busy' : `error ${res.status}`);
    const data = await res.json();
    if (my !== run) return;
    items = data.items || [];
  } catch (err) {
    go.disabled = false;
    say(err.message === 'busy' ? 'The free AI has done all its drawing for today. It resets every night, so please try again tomorrow.'
      : err.message === 'english' ? 'Please type in English, using the letters a to z.'
        : 'Could not reach the AI. Check the internet connection and try again.', true);
    return;
  }
  remember(text);
  strip.replaceChildren(...items.map(card));
  fit();
  showTurnHint();
  if (phoneLandscape()) strip.scrollIntoView({ block: 'start', behavior: 'smooth' });
  speakBtn.hidden = !items.length;
  $('key').hidden = !items.some((i) => i.draw);
  await drawAll(my);
  go.disabled = false;
}

async function drawAll(my) {
  const pics = items.filter((i) => i.draw);
  if (!pics.length) { say(''); return; }
  say(`Drawing ${pics.length} picture${pics.length > 1 ? 's' : ''}…`);
  let failed = 0;
  // Three at a time: quick on a phone without hammering the free tier.
  const queue = [...pics];
  const worker = async () => {
    while (queue.length && my === run) {
      const it = queue.shift();
      if (!(await drawOne(it, my))) failed++;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (my !== run) return;
  say(failed ? `${failed} picture${failed > 1 ? 's' : ''} could not be drawn. The free AI may be used up for today. Try again later.` : 'Tap a picture to hear it.', failed > 0);
}

function drawOne(it, my) {
  const box = it.el.querySelector('.img');
  box.replaceChildren(el('div', { className: 'wait' }));
  const src = `${api}/picture?style=${style}&draw=${encodeURIComponent(it.draw.toLowerCase())}`;
  return new Promise((resolve) => {
    const img = el('img', { alt: it.word, decoding: 'async', crossOrigin: 'anonymous' });
    img.onload = () => { if (my === run || it.el.isConnected) box.replaceChildren(img); resolve(true); };
    img.onerror = () => { box.replaceChildren(el('div', { className: 'oops', textContent: 'Could not draw' })); resolve(false); };
    img.src = src;
  });
}

function card(it) {
  const c = el('button', { type: 'button', className: `card ${it.draw ? 'pic' : 'word'}${it.type ? ` t-${it.type}` : ''}` });
  if (!it.draw) c.style.setProperty('--u', wordUnits(it.word));
  c.style.setProperty('--len', Math.max(6, it.word.length));
  c.setAttribute('aria-label', it.word);
  if (it.draw) c.append(el('div', { className: 'img' }, el('div', { className: 'wait' })));
  c.append(el('div', { className: 'label', textContent: it.word }));
  c.addEventListener('click', () => speak(it.word));
  it.el = c;
  return c;
}

// ---------- fit the sentence on one line (two for long sentences) ----------
const phoneLandscape = () => matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
// A word tile's width, in picture widths, from its length.
const wordUnits = (w) => Math.max(0.5, Math.min(1.4, 0.095 * w.length + 0.2));

function fit() {
  if (!items.length) return;
  const cs = getComputedStyle(strip);
  const W = strip.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
  const gap = parseFloat(cs.columnGap) || 10;
  const units = items.map((i) => (i.draw ? 1 : wordUnits(i.word)));
  const total = units.reduce((s, u) => s + u, 0);
  const n = units.length;
  const land = phoneLandscape();
  const availH = Math.max(160, innerHeight - (land ? 110 : 280)); // keep the strip on screen
  const sizeFor = (rows) => (W - gap * (Math.ceil(n / rows) - 1)) / (total / rows) * (rows > 1 ? 0.92 : 1);
  let rows = 1;
  let S = sizeFor(1);
  if (S < (land ? 90 : 110)) { rows = 2; S = sizeFor(2); }     // long sentence: two rows
  S = Math.min(S, 300, availH / rows / 1.22);                    // not taller than the screen
  S = Math.max(S, 64);                                           // very long sentences simply wrap more
  strip.style.setProperty('--S', `${Math.floor(S)}px`);
}
addEventListener('resize', () => { fit(); showTurnHint(); });

function showTurnHint() {
  const portraitPhone = matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
  $('turn').hidden = !(portraitPhone && items.length > 2);
}

// ---------- speech ----------
function speak(text) {
  return new Promise((done) => {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB'; // English voice
    u.rate = 0.85;
    const t = setTimeout(done, 4000);
    u.onend = u.onerror = () => { clearTimeout(t); done(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}
speakBtn.addEventListener('click', async () => {
  for (const it of items) {
    it.el.classList.add('on');
    await speak(it.word);
    it.el.classList.remove('on');
  }
});

// ---------- recent sentences ----------
function remember(text) {
  recent = [text, ...recent.filter((r) => r.toLowerCase() !== text.toLowerCase())].slice(0, 8);
  store.set('sip:recent', recent);
  showRecent();
}
function showRecent() {
  $('recentBox').hidden = !recent.length;
  $('recent').replaceChildren(...recent.map((r) => {
    const b = el('button', { type: 'button', textContent: r });
    b.addEventListener('click', () => { input.value = r; convert(r); });
    return b;
  }));
}
showRecent();

// ---------- install as an app ----------
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install').hidden = false; });
$('install').addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  $('install').hidden = true;
});
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
$('iosHint').hidden = !(ios && !standalone);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- helpers ----------
function say(text, err = false) { status.textContent = text; status.classList.toggle('err', err); }
function el(tag, props = {}, ...kids) { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; }

// Open with ?text=... (shared links)
const shared = new URLSearchParams(location.search).get('text');
if (shared) { input.value = shared; convert(shared); }
