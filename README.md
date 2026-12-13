# Say it in pictures

Type a sentence and see it as **AAC pictograms**, one picture per word.

> **"A boy is running"** → 🧒 *boy* · 🏃 *run*

Made for nonverbal and autistic children, visual learners, and the parents, teachers and therapists who support them. It runs entirely in the browser: there is no server, no sign-up and no tracking.

## What it does

- **Splits a sentence into pictures.** Each meaningful word gets a pictogram. Small grammar words (*a, the, is, to*) are hidden by default so the strip stays simple, and a setting brings them back.
- **Understands word forms.** *running → run*, *went → go*, *apples → apple*, *don't → not*. Common phrases like *ice cream*, *brush teeth* and *go to bed* become a single picture. Put quotes around any phrase to keep it together: `I like "fire truck"`.
- **Reads aloud.** Tap a picture to hear its word. **Read aloud** speaks the sentence word by word and highlights each picture as it goes.
- **Colour-codes words** with the modified Fitzgerald key used in AAC: yellow for people, green for actions, blue for describing words, orange for things, pink for social words.
- **Lets you fix pictures.** **Another** cycles through other pictograms for the word. **Change** searches with a different word. Your choices are remembered on that device, so the same word always shows the same picture, which matters for AAC users.
- **Prints and shares.** Print a sentence strip, or copy a link that opens the same sentence.
- **Works in other languages.** English, Svenska, Español, Français, Deutsch, Italiano, Português, Nederlands and Polski. Word-form handling (*running → run*) is English-only for now; in other languages each word is looked up as typed.
- **Is accessible.** Large touch targets, the [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/) font, four picture sizes, an optional ALL CAPS mode, dark mode, keyboard support, and no motion when the device asks for reduced motion.

## Run it locally

It is plain HTML, CSS and JavaScript with no build step. ES modules need a local web server rather than opening the file directly:

```bash
git clone https://github.com/<you>/say-it-in-pictures.git
cd say-it-in-pictures
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000
```

## Put it online (GitHub Pages)

1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages**, set *Source* to **Deploy from a branch**, then pick `main` and `/ (root)`.
3. After a minute the app is live at `https://<you>.github.io/say-it-in-pictures/`.

## How it works

```
"A boy is running"
   │  js/text.js      tokenize → expand contractions → join known phrases
   │                  → flag small words → guess base forms (running → run, runn, …)
   ▼
[ boy ] [ running → run ]
   │  js/arasaac.js   for each word try exact keyword matches (bestsearch) for each guess,
   │                  then broader search; skip pictograms flagged sex/violence
   ▼
[ 🖼 boy ] [ 🖼 run ]      js/app.js draws the cards, speech, settings, saved choices
```

| File | What's in it |
|---|---|
| `index.html` | Page structure |
| `css/style.css` | Layout, sizes, Fitzgerald colours, print styles |
| `js/text.js` | Sentence → words (pure functions, unit-tested) |
| `js/arasaac.js` | ARASAAC API client with caching |
| `js/app.js` | UI, speech, settings, saved picture choices |
| `tests/text.test.mjs` | Tests for the text splitting |

Run the tests with Node 18 or newer:

```bash
npm test
```

## Pictograms and licence

The pictograms come from **[ARASAAC](https://arasaac.org)** through its free public API (`api.arasaac.org`):

> The pictographic symbols used are the property of the Government of Aragón and have been created by Sergio Palao for ARASAAC (https://arasaac.org), that distributes them under Creative Commons License BY-NC-SA.

This means the **pictograms may not be used commercially**, and the attribution above must stay visible, as it does in the page footer. If you want to sell this app or use it inside a paid product, switch to a symbol set whose licence allows it, or get permission from ARASAAC.

The **code** in this repository is MIT-licensed (see `LICENSE`).

## Ideas for next steps

- Word-form handling for Swedish and other languages
- A core-vocabulary board to tap words in, as well as typing them
- Saving sentences as visual schedules (first/then, daily routine)
- Exporting a strip as an image or PDF
- An offline mode that caches the pictograms the child uses most
- A choice of other open symbol sets, such as Mulberry or Sclera

Contributions are welcome. Please open an issue first for larger changes, and test with real AAC users where you can.
