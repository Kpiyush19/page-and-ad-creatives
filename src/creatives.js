/* Draws the ads. Layouts are fixed; the words, colours and pictures change.
   Text stays text until the screenshot, so it is always sharp and spelled as
   written, and the logo is the company's own file. */
import fs from "node:fs";
import path from "node:path";
import { askJson, data } from "./claude.js";
import { dataUrl } from "./browser.js";
import { accentCss, flourishes, fontLink, fontStack, surfaces } from "./theme.js";
import { CREATIVE_SPEC, PLAIN } from "./strategy.js";
import { lum } from "./color.js";

export const SIZES = [["wide", 1200, 627], ["square", 1080, 1080], ["tall", 1080, 1350]];
export const LAYOUTS = ["statement", "product", "proof", "before-after", "list", "carousel"];

const esc = (s) => String(s ?? "").replace(/\s*—\s*/g, ", ").replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Everything is drawn in these units, so each size fills its own shape. */
const unit = (w, h) => (w > h ? 0.7 : h > w ? 1.14 : 1);

function css(t, s, w, h) {
  const wide = w > h;
  const u = unit(w, h);
  const px = (n) => `${Math.round(n * u)}px`;
  return `*{box-sizing:border-box;margin:0;padding:0}
:root{${Object.entries(s).map(([k, v]) => `--${k}:${v}`).join(";")}}
body{width:${w}px;height:${h}px;overflow:hidden;background:var(--background);color:var(--foreground);font-family:${fontStack(t.bodyFont)};-webkit-font-smoothing:antialiased}
.ad{width:100%;height:100%;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:${px(44)};padding:${px(wide ? 64 : 72)};position:relative}
.logo{height:${px(46)};width:auto;display:block}.plate{display:inline-block;background:#fff;padding:${px(14)} ${px(20)};border-radius:${px(Math.min(t.cardRadius, 16))}}.plate.ink{background:${t.deep}}
.name{font:700 ${px(36)} ${fontStack(t.headingFont)}}
.main{display:flex;flex-direction:column;justify-content:center;gap:${px(32)};min-height:0;min-width:0}
.eyebrow{font-size:${px(28)};font-weight:600;color:var(--primary-text)}
h1{font-family:${fontStack(t.headingFont)};font-weight:${t.headingWeight};letter-spacing:${(t.headingSpacing - 0.005).toFixed(3)}em;line-height:1.06;text-wrap:balance;overflow-wrap:break-word}
.sub{font-size:${px(36)};line-height:1.35;color:var(--muted-foreground);text-wrap:pretty;max-width:26em}
.foot{display:flex;align-items:center;justify-content:space-between;gap:${px(24)}}
em.accent{${accentCss(t)}}
.cta{background:var(--primary);background-image:var(--button-image);color:var(--primary-foreground);font-weight:${Math.max(600, Number(t.buttonWeight))};font-size:${px(32)};padding:${px(22)} ${px(38)};border-radius:${t.buttonRadius === 999 ? 999 : Math.round(t.buttonRadius * 1.5)}px;white-space:nowrap}
.site{font-size:${px(28)};color:var(--muted-foreground)}
.stat{font-family:${fontStack(t.headingFont)};font-weight:${t.headingWeight};letter-spacing:-.045em;line-height:1.08;color:var(--primary-text);white-space:nowrap}
.source{font-size:${px(26)};color:var(--muted-foreground)}
.split{display:grid;gap:${px(wide ? 56 : 48)};min-height:0;${wide ? "grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);align-items:center" : "grid-template-rows:auto minmax(0,1fr)"}}
.shot{min-height:0;min-width:0;height:100%;display:flex;align-items:center;justify-content:center}
.shot img{max-width:100%;max-height:100%;object-fit:contain;border-radius:${px(Math.max(8, t.cardRadius))};border:1px solid var(--border);box-shadow:0 ${px(24)} ${px(60)} rgb(0 0 0/.14);background:#fff}
.two{display:grid;grid-template-columns:1fr 1fr;gap:${px(24)};min-height:0}
.box{border:1px solid var(--border);border-radius:${px(t.cardRadius * 1.4)};padding:${px(34)};display:flex;flex-direction:column;gap:${px(22)};background:var(--card)}
.box.on{background:var(--primary);background-image:var(--button-image);color:var(--primary-foreground);border-color:transparent}
.box b{font-size:${px(30)};font-weight:650}.box p{font-size:${px(29)};line-height:1.3;display:flex;gap:${px(14)}}.box:not(.on) p{color:var(--muted-foreground)}
.box svg,.pts svg{flex:none;width:${px(32)};height:${px(32)};margin-top:${px(3)}}
.pts{display:flex;flex-direction:column}.pts li{list-style:none;display:flex;gap:${px(22)};align-items:flex-start;font-size:${px(38)};line-height:1.25;padding:${px(20)} 0;border-top:1px solid var(--border)}.pts svg{color:var(--primary-text);width:${px(40)};height:${px(40)}}
.count{font-size:${px(28)};color:var(--muted-foreground);font-variant-numeric:tabular-nums}`;
}

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const CHECK = svg('<path d="M20 6 9 17l-5-5"/>');
const CROSS = svg('<path d="M18 6 6 18M6 6l12 12"/>');

function body(c, run, dir, wide) {
  const pic = (id) => { const p = run.pictures.find((x) => x.id === id); return p && `<div class="shot"><img src="${dataUrl(fs.readFileSync(path.join(dir, p.file)))}" alt=""></div>`; };
  const eyebrow = c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : "";
  const sub = c.sub ? `<p class="sub">${esc(c.sub)}</p>` : "";
  // The accent phrase is words from the headline itself, never extra words.
  const words = esc(c.headline);
  const mark = c.accent && esc(c.accent);
  // A full stop or comma after the phrase goes inside it, or the phrase's own spacing pushes it away.
  const at = mark ? words.indexOf(mark) : -1;
  const end = at < 0 ? -1 : at + mark.length + (words.slice(at + mark.length).match(/^[.,!?:;]+/)?.[0].length || 0);
  const h = (max) => `<h1 data-fit="${max}">${at < 0 ? words : `${words.slice(0, at)}<em class="accent">${words.slice(at, end)}</em>${words.slice(end)}`}</h1>`;
  const shot = c.picture && pic(c.picture);
  if (shot) return `<div class="split"><div class="main"${wide ? "" : ' style="justify-content:flex-start"'}>${eyebrow}${h(wide ? 92 : 80)}${wide || c.layout === "card" ? sub : ""}</div>${shot}</div>`;
  if (c.stat && wide) return `<div class="split"><div class="main">${eyebrow}<div class="stat" data-fit="300">${esc(c.stat)}</div></div><div class="main">${h(72)}${sub}${c.source ? `<div class="source">${esc(c.source)}</div>` : ""}</div></div>`;
  if (c.stat) return `<div class="main">${eyebrow}<div class="stat" data-fit="300">${esc(c.stat)}</div>${h(64)}${sub}${c.source ? `<div class="source">${esc(c.source)}</div>` : ""}</div>`;
  if (c.left && c.right) {
    const box = (b, on) => `<div class="box${on ? " on" : ""}"><b>${esc(b.title)}</b>${(b.items || []).slice(0, 4).map((i) => `<p>${on ? CHECK : CROSS}<span>${esc(i)}</span></p>`).join("")}</div>`;
    const two = `<div class="two">${box(c.left)}${box(c.right, true)}</div>`;
    return wide ? `<div class="split"><div class="main">${eyebrow}${h(80)}</div>${two}</div>` : `<div class="main">${eyebrow}${h(84)}${two}</div>`;
  }
  if (c.points) {
    const pts = `<ul class="pts">${c.points.slice(0, 5).map((p) => `<li>${CHECK}<span>${esc(p)}</span></li>`).join("")}</ul>`;
    return wide ? `<div class="split"><div class="main">${eyebrow}${h(84)}</div>${pts}</div>` : `<div class="main">${eyebrow}${h(88)}${pts}</div>`;
  }
  return `<div class="main">${eyebrow}${h(wide ? 132 : 124)}${sub}</div>`;
}

function html(c, run, dir, w, h, foot) {
  const tone = surfaces(run.tokens)[c.tone] ? c.tone : "light";
  const s = { ...surfaces(run.tokens)[tone], ...flourishes(run.tokens)[tone] };
  // Which logo can be read is a matter of the colour behind it, not the tone's name:
  // on a dark site even the "light" tone is dark.
  const back = lum(s.background);
  const reads = (l) => (Math.max(l.lum, back) + 0.05) / (Math.min(l.lum, back) + 0.05) >= 3;
  const right = run.logos.find(reads);
  const any = right || run.logos[0];
  // On brand colour a coloured logo gets its own plate, so it never clashes. A white or black one needs none.
  const plain = any && (any.lum > 0.8 || any.lum < 0.06);
  const plate = any && (!right || (c.tone === "brand" && !any.boxed && !plain));
  const img = any && `<img class="logo" src="${dataUrl(fs.readFileSync(path.join(dir, any.file)))}" alt="">`;
  const mark = any ? (plate ? `<span class="plate${any.needs === "dark" ? " ink" : ""}">${img}</span>` : img) : `<div class="name">${esc(run.company.name)}</div>`;
  return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${fontLink(run.tokens)}"><style>${css(run.tokens, s, w, h)}</style><div class="ad"><div>${mark}</div>${body(c, run, dir, w > h)}<div class="foot">${foot}</div></div>`;
}

/* Runs in the page: the largest type that fits, down to a floor. */
const fit = ({ u }) => {
  const area = document.querySelector(".ad").children[1];
  const over = () => {
    const a = area.getBoundingClientRect();
    // An accent phrase is measured with its line: a different face makes its own box taller than the line it sits in.
    return [...area.querySelectorAll("*:not(em)")].some((e) => { const r = e.getBoundingClientRect(); return r.bottom > a.bottom + 1 || r.top < a.top - 1 || r.right > a.right + 1; }) || [...area.querySelectorAll("h1,.stat")].some((e) => e.scrollWidth > e.clientWidth + 1)
      || [...area.querySelectorAll(".shot")].some((e) => e.getBoundingClientRect().height < document.body.clientHeight * 0.34);
  };
  const els = [...area.querySelectorAll("[data-fit]")];
  let k = 1;
  const set = () => els.forEach((e) => { e.style.fontSize = `${e.dataset.fit * u * k}px`; });
  set();
  while (over() && k > 0.42) { k -= 0.03; set(); }
  return { fits: !over(), size: k };
};

async function draw(page, c, run, dir, w, h, foot) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html(c, run, dir, w, h, foot), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const r = await page.evaluate(fit, { u: unit(w, h) });
  return { png: await page.screenshot({ type: "png" }), ...r };
}

export async function render(dir, run, browser, { zip, only } = {}) {
  const out = path.join(dir, "creatives");
  fs.mkdirSync(out, { recursive: true });
  const notes = [];
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });
  await Promise.all(run.creatives.filter((c) => !only || only.includes(c.id)).map(async (c) => {
    const page = await ctx.newPage();
    for (const f of fs.readdirSync(out)) if (f.startsWith(`${c.id}-`) || f === `${c.id}.zip`) fs.rmSync(path.join(out, f));
    const foot = `<span class="cta">${esc(c.cta || run.cta.label)}</span><span class="site">${esc(run.company.domain)}</span>`;
    c.files = [];
    if (c.layout === "carousel" && c.cards?.length) {
      const files = [];
      for (let i = 0; i < c.cards.length; i++) {
        const last = i === c.cards.length - 1;
        // The last card turns to the brand colour to stand out. Where the brand's button is a gradient, the button does that on its own.
        const closing = run.tokens.gradient ? c.tone : c.tone === "brand" ? "dark" : "brand";
        const card = { layout: "card", tone: last ? closing : c.tone, eyebrow: i ? "" : c.eyebrow, ...c.cards[i] };
        const r = await draw(page, card, run, dir, 1080, 1080, last ? foot : `<span class="count">${i + 1} of ${c.cards.length}</span><span class="site">${esc(run.company.domain)}</span>`);
        if (!r.fits) notes.push(`${c.id} card ${i + 1}: the words do not fit`);
        files.push({ name: `${c.id}-${i + 1}.png`, data: r.png });
        c.files.push({ file: `creatives/${c.id}-${i + 1}.png`, png: r.png });
      }
      for (const f of files) fs.writeFileSync(path.join(out, f.name), f.data);
      fs.writeFileSync(path.join(out, `${c.id}.zip`), zip(files));
    } else {
      for (const [name, w, h] of SIZES) {
        const r = await draw(page, c, run, dir, w, h, foot);
        if (!r.fits) notes.push(`${c.id} ${name}: the words do not fit`);
        fs.writeFileSync(path.join(out, `${c.id}-${name}.png`), r.png);
        c.files.push({ file: `creatives/${c.id}-${name}.png`, png: r.png });
      }
    }
    await page.close();
  }));
  await ctx.close();
  return notes;
}

/** Keep only what the layouts can draw. */
export function tidy(list, pictures) {
  const ok = new Set(pictures.map((p) => p.id));
  const ids = new Set();
  return list.filter((c) => c?.headline || c?.cards?.length).map((c) => {
    const x = { ...c };
    x.id = String(c.id || c.layout).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ad";
    while (ids.has(x.id)) x.id += "-b";
    ids.add(x.id);
    if (!["light", "soft", "dark", "brand"].includes(x.tone)) x.tone = "light";
    if (x.layout !== "product" || !ok.has(x.picture)) { delete x.picture; if (x.layout === "product") x.layout = "statement"; }
    if (x.layout !== "proof") delete x.stat;
    if (x.layout !== "before-after") { delete x.left; delete x.right; }
    if (x.layout !== "list") delete x.points;
    if (x.layout !== "carousel") delete x.cards;
    else { x.cards = x.cards.slice(0, 8).map((k) => ({ ...k, picture: ok.has(k.picture) ? k.picture : undefined })); x.headline ||= x.cards[0].headline; }
    return x;
  });
}

export const reviewCreatives = (run, notes, shrink) => askJson({
  system: `You are a strict design lead checking ads before a customer sees them. You see each ad's data and its pictures.
${CREATIVE_SPEC}
Look for: words too small or too many, a weak or vague headline, awkward line breaks, big empty areas, a picture that cannot be read at that size, a layout that does not suit the content, two ads that say the same thing.
Answer with only JSON: {"fixes": [{"id": "<id>", "why": "<a few words>", "set": {<only the fields to change, with new values>}}]}. An empty list is fine. You may change the layout, tone, picture or words. No new facts. ${PLAIN}`,
  parts: [notes.length && `Measured problems:\n${notes.join("\n")}`, data("pictures", run.pictures.map((p) => `${p.id} ${p.kind}, ${p.width}x${p.height}: ${p.shows}`).join("\n")),
    ...run.creatives.flatMap((c) => [data(c.id, { ...c, files: undefined, why: undefined, evidence: undefined, post: undefined }), ...shrink[c.id].map((j) => ({ image: j }))])],
});
