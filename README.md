# Page and ad creatives

Type one prompt. Get a landing page built with Tailwind CSS and a set of ads to match, in the company's own look, with every claim traced to something the company has published.

```
npm run pages -- "Build a landing page and ad creatives for avoma.com, for sales teams thinking of leaving Gong"
```

## Set up

1. `npm install`
2. Copy `.env.example` to `.env` and paste your [SerpApi key](https://serpapi.com/manage-api-key) after `SERPAPI_KEY=`.
3. Sign in to Claude Code on this computer if you have not already. Model calls use that login.

You need Node 22.2 or newer, and Chrome or a browser Playwright has downloaded.

Without a SerpApi key the tool reads LinkedIn's and Google's public ad pages directly and skips Meta.

## What happens

1. **Company.** Reads the website: colours (a gradient button and an accent phrase in headings included), fonts, corners, logo, pictures, and the words on up to twelve pages. It prefers case studies, reports, pricing, security and integrations, and skips articles, videos and forms. Product scenes built from many small pieces are photographed whole, from the page you ask to rebuild and from the home page.
2. **Ads.** Pulls the company's live ads and those of three or four competitors, then labels each by format, picture, message, style, proof and offer.
3. **Facts.** Collects what the company says about itself. Each fact keeps the exact quote and page. A fact whose quote is not on the page is dropped.
4. **Pages to build.** Suggests three to five, each with the ads it would answer, and builds the one that fits your prompt.
5. **Page.** Plans the sections, pulls each from the stored library, rewrites it for the company and compiles it with Tailwind.
6. **Creatives.** Five ads in different layouts. Four come in 1200×627, 1080×1080 and 1080×1350; the carousel is a set of square cards and a zip.
7. **Checks.** Measures the page on desktop and phone, looks at the screenshots, redoes weak sections, then checks every claim and number against the sources.

## What you get

Each run is a folder in `runs/`.

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `assets/` | The page. Open it or host it anywhere. |
| `creatives/` | The ads as PNGs, and a zip for the carousel |
| `ads.md` | Text to run with each ad, and Google search ads |
| `report.md` | The angle, the ads behind it, sources for the facts, and what to check |
| `screenshots/` | The full page on desktop and phone |

Anything the company has not published shows on the page as a yellow dashed placeholder and is listed in the report.

## Change it

```
npm run pages -- edit "make the hero shorter and add a pricing section"
npm run pages -- edit "use #1a56db as the main colour"
npm run pages -- edit "turn the proof ad into a list, keep the words"
npm run pages -- undo
npm run pages -- approve
```

A colour change restyles the page and every ad. `approve` freezes a copy in `approved/`; later edits leave it alone until you approve again.

Edits apply to the last run. Add `--run <name>` for an older one, and `list` to see them all.

## Options

| Option | What it does |
|---|---|
| `--competitors "Gong, Fathom"` | Whose ads to read |
| `--ideas` | Stop after the page suggestions |
| `--idea 2` | Build suggestion 2 from the last `--ideas`. Use it without a prompt. |
| `--domain toasttab.com` | Set the website when a name is shared |
| `--run <name>` | Work on an older run |
| `--open` | Open the page when done |

Put a page address in the prompt to rebuild that page.

In Claude Code, `/page <what to build>` does the same from this folder.

## Sample page

`docs/docket/` is a page this tool built for Docket, a rebuild of its paid ads page. GitHub Pages serves it from the `docs/` folder. It is a sample, not Docket's official website.

## What it does not do

- Publish the page to a web address, or add tracking pixels.
- Import Figma templates.
- Copy commercial fonts. If a font is not on Google Fonts, a close one is used and the report says which.

## Cost

SerpApi answers are kept for a week in `.cache/`, so running the same companies again uses no searches. A first run with three competitors uses about 12 to 16. The report gives the searches used and the list price of the model calls.

## Licences

Sections come from Svelte Efferd (MIT) and icons from Lucide (ISC). See `blocks/`.
