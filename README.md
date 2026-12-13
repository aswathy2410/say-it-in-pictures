# Say it in pictures

**Type a sentence. An AI model running in your browser draws each word as an AAC picture.**

> *"A boy is running"* → `[picture: a boy]` `is` `[picture: a child running]`

AAC (Augmentative and Alternative Communication) uses pictures to support nonverbal and autistic children and visual learners. This project generates AAC-style pictures **on the user's own computer**: no server, no API key, and nothing the user types leaves their device.

**Live demo:** https://aswathy2410.github.io/say-it-in-pictures/ (Chrome or Edge, laptop or desktop)

## How it works

```
"A boy is running"
      │
      ▼  1. Language understanding (compromise NLP)
  A [Determiner]  boy [Noun]  is [Copula]  running [Verb → run]
      │
      ▼  2. Prompt building (text.js)
  word tile "A" · "a boy, <style>" · word tile "is" · "a child running, <style>"
      │
      ▼  3. Image generation (imagegen.js): SD-Turbo, ONNX Runtime Web, WebGPU
  CLIP tokenizer → text encoder → 1-step UNet denoise → VAE decoder → 512×512 PNG
      │
      ▼  4. Consistency
  seed = hash(word description), so the same word always gives the same picture;
  images are cached in the browser
```

| Step | What happens | Tech |
|---|---|---|
| Understand | Tags each word as a thing, action, describing word or grammar word, and finds base forms (*running → run*, *girls → girl*) | [compromise](https://github.com/spencermountain/compromise) |
| Describe | Turns each word into something drawable: actions become *"a child running"*, feelings become *"the face of a child looking happy"*, and abstract core words get a readable concept (*want → a child reaching out*, *not → a big red cross*) | `text.js` |
| Style | A fixed hidden style is added to every prompt: flat vector pictogram, thick outlines, bold colours, white background, no text. The user only types the sentence. | `text.js` |
| Draw | [SD-Turbo](https://huggingface.co/stabilityai/sd-turbo) generates a 512×512 image in a **single denoising step**, which makes in-browser generation fast | `imagegen.js`, [ONNX Runtime Web](https://onnxruntime.ai/), WebGPU |
| Stay consistent | A deterministic seed per word means *boy* looks the same every time, which matters for AAC users. **Try another** picks a new version and remembers it. | `text.js`, `app.js` |
| Stay safe | Some words are never sent to the model and stay as word tiles | `text.js` |

Grammar words such as *is*, *the* and *to* are shown as word tiles, not pictures.

## Run it

It's a static site with no build step.

```bash
python3 -m http.server 8000
# open http://localhost:8000 in Chrome or Edge
```

The first conversion downloads the model (about 2.4 GB) from Hugging Face and stores it in the browser's Cache Storage. Later visits start in seconds. **How it works → Remove the AI model** frees the space.

**Requirements:** a browser with WebGPU (Chrome or Edge 113+) and a graphics card with about 4 GB of memory. Most phones and older laptops can't run it.

## Tests

```bash
npm install
npm test
```

The tests check the language step: which words become pictures, the generated descriptions, blocked words and seed stability.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css` | The page |
| `app.js` | UI: convert, progress, picture cards, read-aloud on tap |
| `text.js` | Sentence → picture descriptions and word tiles |
| `imagegen.js` | SD-Turbo pipeline in the browser (download, cache, tokenize, encode, denoise, decode) |
| `text.test.mjs` | Unit tests |

## Limits and next steps

- **AI pictures can be wrong.** Check them before using them with a child. Ready-made symbol sets like ARASAAC are still the gold standard for consistency.
- **Style is set by the prompt only.** The next step is fine-tuning a LoRA on openly licensed AAC symbols (for example Mulberry Symbols or OpenMoji) for a much more consistent pictogram look.
- English only for now.

## Credits and licences

- Code: MIT (see `LICENSE`)
- SD-Turbo © Stability AI, under the Stability AI Non-Commercial Research Community License (non-commercial use only)
- ONNX export: [schmuell/sd-turbo-ort-web](https://huggingface.co/schmuell/sd-turbo-ort-web)
- Pipeline approach adapted from [web-txt2img](https://www.npmjs.com/package/web-txt2img) (MIT)
- Language library: compromise (MIT). Tokenizer: transformers.js (Apache 2.0)
