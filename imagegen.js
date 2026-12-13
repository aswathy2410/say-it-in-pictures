// imagegen.js — text-to-image entirely in the browser.
//
// Model: SD-Turbo (Stability AI), ONNX export by schmuell for onnxruntime-web.
// Runtime: onnxruntime-web on WebGPU. Tokenizer: CLIP tokenizer via transformers.js.
// SD-Turbo makes a 512x512 image in a single denoising step, which is what makes
// in-browser generation fast enough. Pipeline adapted from web-txt2img (MIT).

const ORT_VERSION = '1.31.1';
const ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort.webgpu.min.mjs`;
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const MODEL_BASE = 'https://huggingface.co/schmuell/sd-turbo-ort-web/resolve/main';
const MODEL_CACHE = 'sip-sd-turbo-v1';
const IMAGE_CACHE = 'sip-images-v1';

const PARTS = {
  text_encoder: { url: 'text_encoder/model.onnx', mb: 1700, dims: { batch_size: 1 } },
  unet: { url: 'unet/model.onnx', mb: 640, dims: { batch_size: 1, num_channels: 4, height: 64, width: 64, sequence_length: 77 } },
  vae_decoder: { url: 'vae_decoder/model.onnx', mb: 95, dims: { batch_size: 1, num_channels_latent: 4, height_latent: 64, width_latent: 64 } },
};
export const TOTAL_MB = Object.values(PARTS).reduce((a, p) => a + p.mb, 0);

let ort = null;
let tokenizer = null;
const sessions = {};
let queue = Promise.resolve(); // one image at a time on the GPU

/** Can this browser run the model? Returns { ok, reason }. */
export async function checkSupport() {
  if (!('gpu' in navigator)) return { ok: false, reason: 'no-webgpu' };
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { ok: false, reason: 'no-adapter' };
    return { ok: true };
  } catch { return { ok: false, reason: 'no-adapter' }; }
}

/** True if the model files are already saved in this browser. */
export async function isDownloaded() {
  try {
    const cache = await caches.open(MODEL_CACHE);
    for (const p of Object.values(PARTS)) if (!(await cache.match(`${MODEL_BASE}/${p.url}`))) return false;
    return true;
  } catch { return false; }
}

/**
 * Download (first time only) and start the model.
 * onProgress({ stage: 'download' | 'start', loadedMB, totalMB })
 */
export async function loadModel(onProgress = () => {}) {
  if (sessions.unet) return;
  ort = await import(ORT_URL);
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
  ort.env.wasm.numThreads = 1; // GitHub Pages is not cross-origin isolated

  const { AutoTokenizer, env } = await import(TRANSFORMERS_URL);
  env.allowLocalModels = false;
  tokenizer = await AutoTokenizer.from_pretrained('Xenova/clip-vit-base-patch16');
  tokenizer.pad_token_id = 0;

  const options = {
    executionProviders: ['webgpu'],
    enableMemPattern: false,
    enableCpuMemArena: false,
    extra: { session: { disable_prepacking: '1', use_device_allocator_for_initializers: '1', use_ort_model_bytes_directly: '1', use_ort_model_bytes_for_initializers: '1' } },
  };

  let doneMB = 0;
  for (const [name, part] of Object.entries(PARTS)) {
    const bytes = await fetchCached(`${MODEL_BASE}/${part.url}`, part.mb, (mb) =>
      onProgress({ stage: 'download', loadedMB: doneMB + mb, totalMB: TOTAL_MB }));
    doneMB += part.mb;
    onProgress({ stage: 'start', loadedMB: doneMB, totalMB: TOTAL_MB });
    const extra = name === 'text_encoder' ? { preferredOutputLocation: { last_hidden_state: 'gpu-buffer' } } : {};
    sessions[name] = await ort.InferenceSession.create(bytes, { ...options, ...extra, freeDimensionOverrides: part.dims });
  }
}

/** Fetch a large file with progress, keeping a copy in Cache Storage for next visit. */
async function fetchCached(url, approxMB, onMB) {
  let cache = null;
  try { cache = await caches.open(MODEL_CACHE); } catch { /* private mode: no cache */ }
  const hit = cache && (await cache.match(url));
  if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onMB(approxMB); return b; }

  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  let bytes = total ? new Uint8Array(total) : null; // preallocate: these files are big
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (bytes && got + value.length <= bytes.length) bytes.set(value, got); else parts.push(value);
    got += value.length;
    onMB(got / 1048576);
  }
  if (!bytes || parts.length) { // size unknown or wrong: join the pieces
    const all = new Uint8Array(got);
    let o = 0;
    if (bytes) { all.set(bytes.subarray(0, Math.min(bytes.length, got)), 0); o = Math.min(bytes.length, got); }
    for (const p of parts) { all.set(p, o); o += p.length; }
    bytes = all;
  } else if (got < bytes.length) bytes = bytes.subarray(0, got);
  try { await cache?.put(url, new Response(bytes)); } catch { /* storage full: still works, just downloads again next time */ }
  return bytes;
}

/**
 * Make one 512x512 picture. Same prompt + seed always gives the same picture,
 * and finished pictures are cached so repeats are instant. Returns a Blob (PNG).
 */
export function generate(prompt, seed) {
  const job = queue.then(() => generateNow(prompt, seed));
  queue = job.catch(() => {});
  return job;
}

async function generateNow(prompt, seed) {
  const key = `https://cache.local/${seed}/${encodeURIComponent(prompt)}`;
  let cache = null;
  try { cache = await caches.open(IMAGE_CACHE); const hit = await cache.match(key); if (hit) return hit.blob(); } catch { /* no cache */ }
  if (!sessions.unet) throw new Error('Model not loaded');

  // 1. Text -> token ids -> text embedding
  const { input_ids } = await tokenizer(prompt, { padding: 'max_length', max_length: 77, truncation: true, return_tensor: false });
  const ids = Int32Array.from(input_ids);
  const enc = await sessions.text_encoder.run({ input_ids: new ort.Tensor('int32', ids, [1, ids.length]) });
  const hidden = enc.last_hidden_state;

  // 2. One denoising step from seeded noise (SD-Turbo is distilled for a single step)
  const shape = [1, 4, 64, 64];
  const sigma = 14.6146;
  const noise = randn(shape.reduce((a, b) => a * b), sigma, seed);
  const scaled = noise.map((v) => v / Math.sqrt(sigma * sigma + 1));
  const out = await sessions.unet.run({
    sample: new ort.Tensor('float32', scaled, shape),
    timestep: new ort.Tensor('int64', [999n], [1]),
    encoder_hidden_states: hidden,
  });
  hidden.dispose?.();
  const eps = (out.out_sample ?? Object.values(out)[0]).data;

  // Euler step to the clean latent, then undo the VAE scaling
  const latent = new Float32Array(noise.length);
  for (let i = 0; i < noise.length; i++) latent[i] = (noise[i] - sigma * eps[i]) / 0.18215;

  // 3. Latent -> pixels
  const dec = await sessions.vae_decoder.run({ latent_sample: new ort.Tensor('float32', latent, shape) });
  const blob = await toPng(dec.sample ?? Object.values(dec)[0]);
  try { await cache?.put(key, new Response(blob)); } catch { /* ignore */ }
  return blob;
}

function randn(n, scale, seed) {
  let t = seed >>> 0;
  const rand = () => { // mulberry32
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()) * scale;
  return out;
}

async function toPng(t) {
  const [, , h, w] = t.dims;
  const d = t.data;
  const px = new Uint8ClampedArray(w * h * 4);
  const c = (v) => Math.round(Math.min(1, Math.max(0, v / 2 + 0.5)) * 255);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = c(d[i]);
    px[i * 4 + 1] = c(d[w * h + i]);
    px[i * 4 + 2] = c(d[2 * w * h + i]);
    px[i * 4 + 3] = 255;
  }
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** Remove the downloaded model from this browser (frees ~2.4 GB). */
export async function deleteModel() {
  try { await caches.delete(MODEL_CACHE); await caches.delete(IMAGE_CACHE); } catch { /* ignore */ }
}
