/* The customer's look as shadcn colour names, which is what the stored
   sections are written against. One change here restyles page and ads. */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT } from "./env.js";
import { contrast, lum, mix, onColor, readable } from "./color.js";

function surface(t, bg, ink) {
  const dark = lum(bg) < 0.25;
  // A gradient button keeps its own colours, so its base colour is not lightened.
  const primary = dark && lum(t.primary) < 0.12 && !t.gradient ? mix(t.primary, "#ffffff", 0.35) : t.primary;
  const card = dark ? mix(bg, "#ffffff", 0.06) : bg === t.background ? bg : t.background;
  const muted = bg === t.background && !dark ? t.soft : mix(bg, ink, 0.06);
  return {
    background: bg, foreground: ink, card, "card-foreground": ink, popover: card, "popover-foreground": ink,
    primary, "primary-foreground": primary === t.primary ? t.onPrimary : onColor(primary),
    // A yellow or lime cannot be darkened into text without turning olive.
    "primary-text": !dark && contrast(t.primary, bg) < 2 ? ink : readable(t.primary, bg, 4.5),
    secondary: muted, "secondary-foreground": ink, muted, "muted-foreground": bg === t.background ? t.muted : readable(mix(ink, bg, 0.3), bg, 5),
    accent: muted, "accent-foreground": ink, destructive: "#c62828",
    border: bg === t.background ? t.border : mix(bg, ink, 0.14), input: bg === t.background ? t.border : mix(bg, ink, 0.18), ring: primary,
    "chart-1": primary, "chart-2": t.accent, "chart-3": mix(primary, ink, 0.4), "chart-4": mix(primary, bg, 0.4), "chart-5": mix(ink, bg, 0.5),
    sidebar: card, "sidebar-foreground": ink, "sidebar-primary": primary, "sidebar-primary-foreground": onColor(primary), "sidebar-accent": muted, "sidebar-accent-foreground": ink, "sidebar-border": t.border, "sidebar-ring": primary,
  };
}

export function surfaces(t) {
  const siteDark = lum(t.background) < 0.25;
  return {
    light: surface(t, t.background, t.ink),
    soft: surface(t, t.soft, t.ink),
    dark: surface(t, siteDark ? mix(t.background, "#ffffff", 0.05) : t.deep, siteDark ? t.ink : "#ffffff"),
    brand: (() => {
      // Body text sits on this one, so a mid-tone brand colour is deepened a touch.
      const bg = readable(t.primary, t.onPrimary, 4.8);
      const s = surface(t, bg, t.onPrimary);
      return { ...s, primary: t.onPrimary, "primary-foreground": bg, "primary-text": t.onPrimary, "muted-foreground": readable(mix(t.onPrimary, bg, 0.1), bg, 4.5), ring: t.onPrimary };
    })(),
  };
}

/** What one colour cannot say: the gradient on main buttons, and the phrase a
    company sets apart inside its headings. Per tone, so both always read. */
export function flourishes(t) {
  const a = t.headingAccent;
  return Object.fromEntries(Object.entries(surfaces(t)).map(([tone, s]) => {
    const reads = !!a?.stops?.every((c) => contrast(c, s.background) >= 3);
    return [tone, {
      "button-image": t.gradient && tone !== "brand" ? t.gradient : "none",
      "accent-image": reads ? a.gradient : "none",
      "accent-color": reads ? "transparent" : a?.stops ? s["primary-text"] : "inherit",
    }];
  }));
}
export const accentCss = (t) => (t.headingAccent
  ? `font-family: ${t.headingAccent.font ? fontStack(t.headingAccent.font) : "inherit"}; font-style: ${t.headingAccent.italic ? "italic" : "inherit"}; font-weight: ${t.headingAccent.weight}; letter-spacing: 0; font-variant-numeric: lining-nums; color: var(--accent-color); background-image: var(--accent-image); -webkit-background-clip: text; background-clip: text; -webkit-box-decoration-break: clone; box-decoration-break: clone; padding-inline: 0.04em 0.14em;`
  : "font-style: inherit;");

const vars = (o) => Object.entries(o).map(([k, v]) => `  --${k}: ${v};`).join("\n");
export const fontLink = (t) => `https://fonts.googleapis.com/css2?${[...new Set([t.headingFont.query, t.bodyFont.query, t.headingAccent?.font?.query].filter(Boolean))].join("&")}&display=swap`;
export const fontStack = (f) => `"${f.family}", ${/serif|playfair|garamond|newsreader|lora|merriweather|baskerville|caslon|fraunces/i.test(f.family) ? "Georgia, serif" : "ui-sans-serif, system-ui, sans-serif"}`;

export function inputCss(t) {
  const s = surfaces(t);
  const f = flourishes(t);
  const names = Object.keys(s.light);
  return `@import "tailwindcss" source(none);
@import "tw-animate-css";
@source "./index.html";
@custom-variant dark (&:is(.dark, .dark *));

@theme inline {
${names.map((n) => `  --color-${n}: var(--${n});`).join("\n")}
  --font-sans: ${fontStack(t.bodyFont)};
  --font-heading: ${fontStack(t.headingFont)};
  --radius-sm: calc(var(--radius) * 0.5);
  --radius-md: calc(var(--radius) * 0.75);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.3);
  --radius-2xl: calc(var(--radius) * 1.6);
}

:root, .tone-light {
  --radius: ${t.cardRadius}px;
  --button-radius: ${t.buttonRadius}px;
${vars(s.light)}
${vars(f.light)}
}
.tone-soft {
${vars(s.soft)}
${vars(f.soft)}
}
.tone-dark {
${vars(s.dark)}
${vars(f.dark)}
}
.tone-brand {
${vars(s.brand)}
${vars(f.brand)}
}

@layer base {
  *, ::before, ::after { border-color: var(--border); }
  html { scroll-behavior: smooth; }
  body { background: var(--background); color: var(--foreground); font-family: var(--font-sans); -webkit-font-smoothing: antialiased; overflow-x: clip; }
  h1, h2, h3, h4 { font-family: var(--font-heading); text-wrap: balance; }
  h1, h2 { letter-spacing: ${t.headingSpacing.toFixed(3)}em; }
  p, li { text-wrap: pretty; }
  summary { list-style: none; cursor: pointer; }
  summary::-webkit-details-marker { display: none; }
}

/* Outside the layers so the customer's button shape always wins. */
[data-slot="button"] { border-radius: var(--button-radius); font-weight: ${t.buttonWeight}; }
[data-slot="button"].bg-primary { background-image: var(--button-image); background-origin: border-box; }
[data-slot="button"].bg-primary:hover { filter: brightness(1.08); }
[data-accent] { ${accentCss(t)} }
h1, h2 { font-weight: ${t.headingWeight}; }
[data-section] { background: var(--background); color: var(--foreground); overflow-x: clip; }
[data-section="header"] { overflow: visible; }
[data-todo] { background: #fff3bf; color: #5c4400; border: 1px dashed #b08900; border-radius: 4px; padding: 0 .3em; font-style: normal; }
@media (prefers-reduced-motion: reduce) { *, ::before, ::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; } }
`;
}

export function compile(dir, tokens) {
  fs.writeFileSync(path.join(dir, "data/input.css"), inputCss(tokens).replace('"./index.html"', '"../index.html"'));
  return new Promise((resolve, reject) => {
    const p = spawn(path.join(ROOT, "node_modules/.bin/tailwindcss"), ["-i", path.join(dir, "data/input.css"), "-o", path.join(dir, "styles.css"), "--minify"], { cwd: ROOT });
    let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", reject);
    p.on("close", (c) => (c ? reject(new Error(`Tailwind failed: ${err.slice(-400)}`)) : resolve()));
  });
}
