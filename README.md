# SiiP: Say it in pictures

**A phone app where you type a sentence and AI draws each word as a simple picture.**

> *"A boy is running"* → `A` · [drawing of a boy] · `is` · [drawing of a child running]

Made for nonverbal and autistic children and visual learners. It works on any Android phone or iPhone, can be added to the home screen like a normal app, and is free to run.

**Try it:** https://aswathy2410.github.io/say-it-in-pictures/

## How it works

```
Phone app (GitHub Pages)                    AI backend (Cloudflare Worker, free plan)
────────────────────────                    ──────────────────────────────────────────
"A boy is running"  ── POST /understand ──▶  Llama 3.1 8B (open model) splits the sentence:
                                             A → word · boy → "a boy" · is → word · running → "a child running"
                    ◀── word list ─────────
[A] [🖼] [is] [🖼]  ── GET /picture ──────▶  FLUX.1 schnell (open model) draws
                                             "simple children's line drawing of a boy, ..."
                    ◀── picture ───────────  each picture is cached forever, so it always
                                             looks the same and costs nothing the second time
```

- **Two open-source AI models.** A language model decides which words can be pictured and what to draw. An image model draws them as clean black and white line drawings.
- **Looks like AAC symbols.** Pictures are drawn as flat 2D pictograms with bold outlines, no background and one subject, the way AAC symbol sets look. Places are shown by their most typical object, actions by a simple child figure with motion lines, and feelings by a face.
- **Fitzgerald colour key.** Each picture's border shows its word type, like on AAC boards: yellow for people, green for actions, blue for describing words, orange for things, pink for social words and purple for questions.
- **Looks words up online.** Object words are looked up on Wikipedia first, so the AI knows what unusual words like *magnet* or *axolotl* mean before describing them.
- **Grammar words stay as words.** *a, the, is, to* and similar words are shown as small word tiles, so the sentence still reads naturally.
- **Consistent pictures.** Each picture is saved the first time it is drawn, so the same word always shows the same picture, which matters for AAC users.
- **Child-safe.** Violent or adult words are never sent to the image model.
- **Works like an app.** It installs to the home screen, opens full-screen, works offline for pictures already seen, reads words aloud when tapped, and remembers recent sentences.

## Set it up (about 10 minutes, free)

### 1. The app (GitHub Pages)
Upload all the files in this folder to the repository and turn on **Settings → Pages → Deploy from a branch → main → / (root)**.

### 2. The AI backend (Cloudflare)
1. Create a free account at **dash.cloudflare.com**.
2. Go to **Workers & Pages → Create → Create Worker**. Name it `say-it-in-pictures` and click **Deploy**.
3. Click **Edit code**, delete everything, paste in the contents of `worker.js`, and click **Deploy**.
4. Open the worker's **Settings → Bindings → Add → Workers AI**. Set the variable name to `AI`, then save and deploy.
5. Copy the worker's address, which looks like `https://say-it-in-pictures.YOUR-NAME.workers.dev`. Opening it in a browser should show `{"ok":true,...}`.

### 3. Connect them
In GitHub, open `config.js`, click the pencil icon, paste the address between the quotes, and click **Commit changes**:

```js
export const API_URL = 'https://say-it-in-pictures.YOUR-NAME.workers.dev';
```

If your GitHub Pages address isn't `https://aswathy2410.github.io`, add it to `ALLOWED_ORIGINS` at the top of `worker.js`.

## Put it on a phone

- **Android (Chrome):** open the link, then tap **Install** in the app's top bar, or **⋮ → Add to Home screen**.
- **iPhone (Safari):** open the link, tap **Share → Add to Home Screen**.

## Free limits

Cloudflare's free plan includes 10,000 "neurons" a day, which is enough for well over 100 new pictures a day. Pictures that have been drawn before are served from the cache and don't count. When the day's allowance runs out, the app says so and works again the next day (the limit resets at 00:00 UTC).

## Files

| File | What it does |
|---|---|
| `index.html`, `style.css`, `app.js` | The phone app |
| `config.js` | The address of your AI backend |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | Makes it installable, and keeps seen pictures available offline |
| `worker.js` | The AI backend (paste into Cloudflare) |
| `worker.test.mjs` | Tests for the backend: `npm test` (Node 18+) |

## Credits

- Image model: FLUX.1 [schnell] by Black Forest Labs (Apache 2.0), hosted by Cloudflare Workers AI
- Language model: Llama 3.1 8B Instruct by Meta (Llama 3.1 Community License), hosted by Cloudflare Workers AI
- Font: Atkinson Hyperlegible
- Code: MIT

AI pictures can be wrong. Check them before using them with a child.
