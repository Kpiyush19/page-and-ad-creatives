/* Reads a company's own site: how it looks (colours, type, corners, logo),
   what it says (page text with its address), and its pictures. */
import fs from "node:fs";
import path from "node:path";
import { UA, extOf, inspect, settle, trim } from "./browser.js";
import { contrast, lum, mix, onColor, readable, saturation, toHex } from "./color.js";
import { rootOf } from "./ads.js";

/* Runs in the page. Collects raw measurements; choices are made outside. */
function measure() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 1;
  const g = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (v) => { g.clearRect(0, 0, 1, 1); g.fillStyle = "#000"; g.fillStyle = v; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const key = (c) => c.slice(0, 3).join(",");
  const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
  const top = (m, n = 8) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  const vis = (e, r, s) => r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.1;
  const cookie = (e) => !!e.closest('[id*="cookie" i],[class*="cookie" i],[id*="consent" i],[class*="consent" i],[id*="onetrust" i],[class*="osano" i],[id*="hs-eu" i]');

  // A gradient as its direction and solid colour stops, or null.
  const gradient = (img) => {
    const m = /^linear-gradient\((.*)\)$/s.exec(img || "");
    if (!m) return null;
    const stops = (m[1].match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/gi) || []).map(rgba).filter((c) => c[3] > 0.9).map(key);
    const dir = /^\s*(-?[\d.]+(?:deg|turn|rad)|to [a-z ]+?)\s*,/.exec(m[1])?.[1] || "180deg";
    return stops.length >= 2 ? { dir, stops } : null;
  };

  const buttons = [], texts = new Map(), bands = [], borders = new Map(), radii = new Map(), fonts = new Map();
  for (const e of document.querySelectorAll("body *")) {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    if (!vis(e, r, s) || cookie(e)) continue;
    const bg = rgba(s.backgroundColor);
    const y = r.top + scrollY;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ").trim();
    if (own.length > 1 && s.webkitTextFillColor !== "rgba(0, 0, 0, 0)") {
      const c = rgba(s.color);
      add(texts, `${key(c)}|${parseFloat(s.fontSize) >= 24 ? "h" : "p"}`, own.length);
      add(fonts, `${s.fontFamily}|${parseFloat(s.fontSize) >= 24 ? "h" : "p"}`, own.length);
    }
    if (e.matches('a,button,[role=button],input[type=submit]') && r.width > 60 && r.width < 420 && r.height >= 28 && r.height <= 80) {
      const t = (e.innerText || e.value || "").trim();
      // A gradient fill is the button's colour; the plain colour under it is only a fallback.
      const grad = gradient(s.backgroundImage);
      if ((bg[3] > 0.9 || grad) && t && t.length < 40) buttons.push({ bg: grad ? grad.stops[0] : key(bg), grad, fg: key(rgba(s.color)), text: t, top: y, head: !!e.closest("header,nav"), radius: parseFloat(s.borderTopLeftRadius) || 0, h: r.height, weight: s.fontWeight, transform: s.textTransform });
    }
    if (bg[3] > 0.95 && r.width >= innerWidth * 0.95 && r.height > 160) bands.push({ bg: key(bg), h: r.height, depth: (() => { let d = 0, p = e; while ((p = p.parentElement)) d++; return d; })() });
    if (r.width > 180 && r.width < 900 && r.height > 100 && r.height < 900) {
      const bw = parseFloat(s.borderTopWidth);
      if (bw > 0 && bw <= 2 && s.borderTopStyle === "solid") { const c = rgba(s.borderTopColor); if (c[3] > 0.5) add(borders, key(c), 1); }
      const rad = parseFloat(s.borderTopLeftRadius);
      if (rad > 0 && rad < 60 && (bg[3] > 0.5 || bw > 0 || s.boxShadow !== "none")) add(radii, rad, 1);
    }
  }
  const h1 = [...document.querySelectorAll("h1,h2")].filter((e) => { const r = e.getBoundingClientRect(); return vis(e, r, getComputedStyle(e)) && !cookie(e); }).sort((a, b) => parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize))[0];
  const hs = h1 && getComputedStyle(h1);
  // A phrase inside a heading set in another face, in italics or in a gradient.
  const accents = new Map();
  for (const h of document.querySelectorAll("h1,h2")) {
    const base = getComputedStyle(h);
    if (!vis(h, h.getBoundingClientRect(), base) || cookie(h)) continue;
    for (const e of h.querySelectorAll("span,em,i,b,strong")) {
      const s = getComputedStyle(e);
      if ((e.innerText || "").trim().length < 3 || !vis(e, e.getBoundingClientRect(), s)) continue;
      const grad = /text/.test(s.webkitBackgroundClip || s.backgroundClip || "") ? gradient(s.backgroundImage) : null;
      const italic = s.fontStyle === "italic" && base.fontStyle !== "italic";
      if (s.fontFamily === base.fontFamily && !italic && !grad) continue;
      const k = JSON.stringify({ family: s.fontFamily, italic: s.fontStyle === "italic", weight: s.fontWeight, grad });
      add(accents, k, 1);
    }
  }
  const accent = top(accents, 1)[0];
  const bodyBg = rgba(getComputedStyle(document.body).backgroundColor);
  const htmlBg = rgba(getComputedStyle(document.documentElement).backgroundColor);
  return {
    title: document.title, siteName: document.querySelector('meta[property="og:site_name"]')?.content || "",
    buttons, texts: top(texts, 14), bands, borders: top(borders), radii: top(radii), fonts: top(fonts),
    bodyBg: bodyBg[3] > 0.5 ? key(bodyBg) : htmlBg[3] > 0.5 ? key(htmlBg) : "255,255,255",
    heading: hs && { family: hs.fontFamily, weight: hs.fontWeight, size: parseFloat(hs.fontSize), spacing: hs.letterSpacing === "normal" ? 0 : parseFloat(hs.letterSpacing) / parseFloat(hs.fontSize), color: key(rgba(hs.color)), transform: hs.textTransform },
    accent: accent ? JSON.parse(accent[0]) : null,
  };
}

const hex = (k) => toHex(k.split(",").map(Number));

/* Commercial fonts are not copied. If Google Fonts has the family it is used;
   otherwise a close open one, and the report says so. */
const CLOSE = [[/pp ?editorial|editorial ?new/i, "Playfair Display"], [/circular|cera|gilroy|product ?sans|google ?sans|airbnb/i, "Figtree"], [/graphik|helvetica|haas|suisse|aeonik|s[oö]hne|untitled|neue ?montreal|sf ?pro|arial|system|segoe/i, "Inter"], [/proxima|avenir|museo|brandon|montserrat/i, "Montserrat"], [/gt ?america|gt ?walsheim|basier|matter|euclid|sharp/i, "DM Sans"], [/tiempos|canela|georgia|times|garamond|freight|recoleta|reckless|editorial/i, "Source Serif 4"]];

/** "Plus Jakarta Sans font" and "__Inter_a1b2c3" are Plus Jakarta Sans and Inter. */
export const fontName = (stack) => (stack || "").split(",")[0].replace(/["']/g, "").trim()
  .replace(/^__/, "").replace(/_[0-9a-f]{5,}$/i, "").replace(/_/g, " ").replace(/\s*(variable|var|vf|webfont|fallback|regular|medium|bold|semibold)\b/gi, "").replace(/\s+font$/i, "").trim();

async function webFont(stack, heavy, italic) {
  const name = fontName(stack);
  const has = async (f) => {
    const q = encodeURIComponent(f).replace(/%20/g, "+");
    const weights = italic ? [":ital,wght@1,400;1,500;1,600;1,700", ":ital,wght@1,400;1,700", ":ital@1", ""] : [`:wght@400;500;600;700${heavy ? ";800" : ""}`, ":wght@400;500;600;700", ":wght@400;700", ""];
    for (const w of weights) {
      const u = `https://fonts.googleapis.com/css2?family=${q}${w}`;
      const ok = await fetch(u, { signal: AbortSignal.timeout(8000) }).then((r) => r.ok).catch(() => false);
      if (ok) return `family=${q}${w}`;
    }
    return null;
  };
  if (name) { const q = await has(name); if (q) return { family: name, query: q, theirs: name, exact: true }; }
  const sub = CLOSE.find(([re]) => re.test(stack || ""))?.[1] || (/(^|[^-])\bserif\b/i.test((stack || "").replace(/sans-serif/gi, "")) ? "Source Serif 4" : "Inter");
  return { family: sub, query: await has(sub) || `family=${sub.replace(/ /g, "+")}`, theirs: name || "the system font", exact: false };
}

const ACTION = /demo|start|try|free|sign ?up|book|contact|get|talk|request|buy/i;

async function tokensFrom(m) {
  // Main colour: the fill their call-to-action buttons use most.
  const groups = new Map();
  for (const b of m.buttons) {
    const c = hex(b.bg);
    if (c === hex(m.bodyBg)) continue;
    let score = 1 + saturation(c) * 4;
    if (ACTION.test(b.text)) score += 4;
    if (b.head) score += 2;
    if (b.top < 900) score += 2;
    const gk = groups.get(c) || { score: 0, list: [] };
    gk.score += score; gk.list.push(b); groups.set(c, gk);
  }
  const ranked = [...groups].filter(([c]) => lum(c) < 0.9).sort((a, b) => b[1].score - a[1].score);
  // Many grey buttons do not outvote one coloured call to action at the top of the page.
  const loud = ranked.find(([c, g]) => saturation(c) >= 0.3 && g.list.some((x) => (x.head || x.top < 900) && ACTION.test(x.text)));
  const best = ranked[0] && loud && saturation(ranked[0][0]) < 0.12 ? loud : ranked[0];
  const hexes = (g) => g.stops.map(hex);
  const css = (g) => `linear-gradient(${g.dir}, ${hexes(g).join(", ")})`;
  const background = hex(m.bodyBg);
  const darkSite = lum(background) < 0.25;
  const textOf = (kind) => m.texts.filter(([k]) => k.endsWith(`|${kind}`)).map(([k, n]) => [hex(k.split("|")[0]), n]);
  const heading = m.heading ? hex(m.heading.color) : "#111111";
  const ink = contrast(heading, background) >= 7 ? heading : textOf("h").map(([c]) => c).find((c) => contrast(c, background) >= 7) || (darkSite ? "#ffffff" : "#14151a");
  const primary = best ? best[0] : (saturation(ink) > 0.3 ? ink : "#1f2937");
  const b = best?.[1].list.find((x) => x.grad) || best?.[1].list[0];
  const mutedRaw = textOf("p").map(([c]) => c).find((c) => c !== ink && contrast(c, background) >= 4 && contrast(c, background) < contrast(ink, background) * 0.8 && saturation(c) < 0.6);
  const muted = readable(mutedRaw || mix(ink, background, 0.35), background, 4.8);
  const bandSum = new Map();
  for (const x of m.bands) bandSum.set(hex(x.bg), (bandSum.get(hex(x.bg)) || 0) + x.h);
  const bands = [...bandSum].sort((a, z) => z[1] - a[1]).map(([c]) => c);
  const soft = bands.find((c) => contrast(c, background) >= 1.045 && Math.abs(lum(c) - lum(background)) < 0.22 && contrast(ink, c) >= 7) || mix(background, saturation(primary) > 0.2 ? primary : ink, 0.045);
  const deep = bands.find((c) => lum(c) < 0.12 && c !== background) || (lum(ink) < 0.1 ? ink : mix(primary, "#000000", 0.72));
  const accent2 = ranked.slice(1).map(([c]) => c).find((c) => saturation(c) > 0.35 && contrast(c, primary) > 1.15);
  const lines = m.borders.map(([k, n]) => [hex(k), n]).filter(([c]) => contrast(c, background) > 1.08 && contrast(c, background) < 2.2);
  const border = lines.find(([c, n]) => saturation(c) < 0.08 && n >= lines[0][1] / 3)?.[0] || lines[0]?.[0] || mix(background, ink, 0.12);
  const modal = (arr) => { const c = new Map(); arr.forEach((v) => c.set(v, (c.get(v) || 0) + 1)); return [...c].sort((x, y) => y[1] - x[1])[0]?.[0]; };
  const buttonRadius = best ? (() => { const r = modal(best[1].list.map((x) => (x.radius >= x.h / 2 - 1 ? 999 : Math.round(x.radius)))); return r; })() : 8;
  const cardRadius = Math.min(28, Math.round(m.radii[0]?.[0] ?? 12));
  const famH = m.heading?.family || m.fonts.find(([k]) => k.endsWith("|h"))?.[0].split("|")[0];
  const famP = m.fonts.find(([k]) => k.endsWith("|p"))?.[0].split("|")[0] || famH;
  const heavy = Number(m.heading?.weight || 700) >= 800;
  const [fh, fp, fa] = await Promise.all([webFont(famH, heavy), webFont(famP, false), m.accent && fontName(m.accent.family) !== fontName(famH) ? webFont(m.accent.family, false, m.accent.italic) : null]);
  // Their own button text is kept when it reads on every stop of the gradient.
  const onPrimary = b?.grad ? (hexes(b.grad).every((c) => contrast(hex(b.fg), c) >= 3) ? hex(b.fg) : onColor(primary)) : onColor(primary, b && hex(b.fg));
  return {
    background, ink, muted, soft, border, deep, primary,
    onPrimary,
    gradient: b?.grad ? css(b.grad) : null, gradientStops: b?.grad ? hexes(b.grad) : null,
    headingAccent: m.accent ? { font: fa, italic: m.accent.italic, weight: String(Math.max(400, Math.min(700, Number(m.accent.weight) || 600))), gradient: m.accent.grad ? css(m.accent.grad) : null, stops: m.accent.grad ? hexes(m.accent.grad) : null } : null,
    accent: accent2 || primary,
    buttonRadius, cardRadius,
    buttonWeight: Number(b?.weight) >= 500 ? b.weight : "600",
    headingWeight: String(Math.max(500, Math.min(800, Number(m.heading?.weight) || 700))),
    headingSpacing: Math.max(-0.05, Math.min(0.01, m.heading?.spacing || 0)),
    headingFont: fh, bodyFont: fp,
  };
}

/* ---------- Logo ---------- */

async function grabLogos(page, ctx, dir, log) {
  const marks = await page.evaluate(() => {
    const home = (a) => { try { const u = new URL(a.href, location.href); return u.hostname.replace(/^www\./, "") === location.hostname.replace(/^www\./, "") && u.pathname.replace(/\/(en|us|home)?\/?$/, "") === ""; } catch { return false; } };
    const out = [];
    let n = 0;
    for (const [place, sel] of [["header", "header, nav, [class*=header i], [class*=navbar i], [role=banner]"], ["footer", "footer, [class*=footer i]"]]) {
      const links = [...document.querySelectorAll(sel)].flatMap((z) => [...z.querySelectorAll("a")]).filter(home);
      for (const a of links) {
        const art = [...a.querySelectorAll("svg, img")].filter((e) => { const r = e.getBoundingClientRect(); return r.width >= 24 && r.height >= 12 && r.width < 420 && r.height < 160; }).sort((x, y) => y.getBoundingClientRect().width - x.getBoundingClientRect().width)[0];
        if (!art) continue;
        const tag = `logo-${n++}`;
        art.setAttribute("data-grab", tag);
        let svg = null;
        if (art.tagName.toLowerCase() === "svg" && !art.querySelector("use,image,foreignObject")) {
          const copy = art.cloneNode(true);
          const src = [art, ...art.querySelectorAll("*")];
          [copy, ...copy.querySelectorAll("*")].forEach((e, i) => {
            const s = getComputedStyle(src[i]);
            if (/^(path|g|rect|circle|polygon|ellipse|line|polyline|text|svg)$/i.test(e.tagName)) {
              if (!/url\(/.test(s.fill)) e.setAttribute("fill", s.fill);
              if (s.stroke !== "none" && !/url\(/.test(s.stroke)) { e.setAttribute("stroke", s.stroke); e.setAttribute("stroke-width", s.strokeWidth); }
            }
            e.removeAttribute("class"); e.removeAttribute("style"); e.removeAttribute("data-grab");
          });
          const r = art.getBoundingClientRect();
          if (!copy.getAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
          copy.setAttribute("width", r.width * 4); copy.setAttribute("height", r.height * 4);
          copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
          svg = copy.outerHTML.replace(/<script[\s\S]*?<\/script>/gi, "");
        }
        out.push({ tag, place, svg, src: art.currentSrc || art.src || null });
        break;
      }
    }
    return out;
  });
  const blank = await ctx.newPage();
  const logos = [];
  for (const mark of marks) {
    let buf = mark.svg ? Buffer.from(mark.svg) : null;
    if (!buf && mark.src) buf = await fetchBytes(ctx, mark.src);
    let look = buf && await inspect(blank, buf, 600);
    if (!look) {
      buf = await page.locator(`[data-grab="${mark.tag}"]`).screenshot({ omitBackground: true, timeout: 5000 }).catch(() => null);
      look = buf && await inspect(blank, buf, 600);
    }
    if (!look) continue;
    const file = `logo${logos.length ? "-2" : ""}.${extOf(buf)}`;
    fs.writeFileSync(path.join(dir, file), buf);
    logos.push({ file: `assets/${file}`, ratio: look.width / look.height, lum: look.lum, boxed: look.clear < 0.05, needs: look.lum > 0.55 && look.clear > 0.05 ? "dark" : "light", place: mark.place });
  }
  await blank.close();
  if (!logos.length) log("No logo found in the site's header; the company name is used as text");
  return logos;
}

async function fetchBytes(ctx, url) {
  if (url.startsWith("data:")) { const [h, b] = url.split(/,(.*)/s); return /base64/.test(h) ? Buffer.from(b, "base64") : Buffer.from(decodeURIComponent(b)); }
  const r = await ctx.request.get(url, { timeout: 15_000 }).catch(() => null);
  return r?.ok() ? r.body() : null;
}

/* ---------- Pictures ---------- */

async function grabPictures(page, ctx, dir, start = 0) {
  const list = await page.evaluate(() => {
    const near = (e) => { let p = e; for (let i = 0; i < 7 && p; i++, p = p.parentElement) { const h = p.querySelector("h1,h2,h3"); if (h?.innerText) return h.innerText.trim().slice(0, 120); } return ""; };
    const skip = (e) => e.closest('header,nav,footer,[id*="cookie" i],[class*="cookie" i]');
    const big = [], small = [], seen = new Set();
    for (const i of document.querySelectorAll("img")) {
      const src = i.currentSrc || i.src;
      const r = i.getBoundingClientRect();
      if (!src || seen.has(src) || skip(i) || r.width < 2) continue;
      seen.add(src);
      const row = { src, alt: i.alt || "", near: near(i), w: r.width };
      if (i.naturalWidth >= 480 && r.width >= 260 && r.height >= 140) big.push(row);
      else if (r.height <= 90 && r.width <= 260 && r.width >= 40 && i.alt) {
        let p = i.parentElement; for (let k = 0; k < 4 && p && p.querySelectorAll("img").length < 4; k++) p = p.parentElement;
        if (p && p.querySelectorAll("img").length >= 4) small.push(row);
      }
    }
    return { big: big.slice(0, 12), small: small.slice(0, 20) };
  });
  const blank = await ctx.newPage();
  const save = async (rows, prefix, keep) => {
    const got = await Promise.all(rows.map((r) => fetchBytes(ctx, r.src)));
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const look = got[i] && await inspect(blank, got[i], 560);
      if (!look || !keep(look)) continue;
      const id = `${prefix}-${(prefix === "image" ? start : 0) + out.length + 1}`;
      const file = `${id}.${extOf(got[i])}`;
      fs.writeFileSync(path.join(dir, file), got[i]);
      out.push({ id, file: `assets/${file}`, alt: rows[i].alt, near: rows[i].near, width: look.width, height: look.height, lum: look.lum, thumb: look.jpeg });
    }
    return out;
  };
  const pictures = await save(list.big, "image", (l) => l.width >= 480 && l.height >= 200);
  const logos = await save(list.small, "mark", (l) => l.lum < 0.6 && l.clear > 0.1);
  await blank.close();
  return { pictures, logos };
}

/* A product picture is often not one file but a small scene built from pieces:
   a chat, a card, a few icons. Those are photographed as a visitor sees them,
   at double size so they stay sharp. */
async function grabScenes(browser, url, dir, start, max) {
  const ctx = await browser.newContext({ locale: "en-US", userAgent: UA, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  const out = [];
  try {
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!res?.ok()) return out;
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    await settle(page, 40);
    const found = await page.evaluate((max) => {
      const off = 'header,nav,footer,[id*="cookie" i],[class*="cookie" i],[class*="consent" i],[class*="navbar" i]';
      const near = (e) => { let p = e; for (let i = 0; i < 7 && p; i++, p = p.parentElement) { const h = p.querySelector("h1,h2,h3"); if (h?.innerText) return h.innerText.trim().replace(/\s+/g, " ").slice(0, 120); } return ""; };
      const list = [];
      for (const e of document.querySelectorAll("body *")) {
        if (e.closest(off)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 380 || r.height < 240 || r.width > 1300 || r.height > 860) continue;
        // A scene is mostly picture: no headings or fields, few words, several pieces of art.
        if (e.querySelector("h1,h2,h3,form,input,textarea,iframe") || (e.innerText || "").trim().length > 480) continue;
        const art = [...e.querySelectorAll("img,svg,video,canvas")].filter((a) => { const q = a.getBoundingClientRect(); return q.width >= 24 && q.height >= 24; });
        if (art.length >= 2) list.push(e);
      }
      return list.filter((e) => !list.some((o) => o !== e && o.contains(e))).slice(0, max).map((e, i) => { e.setAttribute("data-scene", i); return { i, near: near(e), words: (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 160) }; });
    }, max);
    const blank = await ctx.newPage();
    // Anything pinned to the screen (menus, chat bubbles, cookie bars) would be photographed on
    // top of every scene. Some arrive late or live in their own shadow tree, so this runs each time.
    const unpin = () => page.evaluate(() => {
      const hide = (root) => { for (const e of root.querySelectorAll("*")) { if (e.shadowRoot) hide(e.shadowRoot); const s = getComputedStyle(e); if (s.position === "fixed" || (s.position === "sticky" && e.matches("header,nav,[class*=navbar i]")) || e.matches('[id*="cookie" i],[class*="cookie" i],[class*="consent" i]')) e.style.setProperty("display", "none", "important"); } };
      hide(document.body);
    }).catch(() => {});
    for (const f of found) {
      const el = page.locator(`[data-scene="${f.i}"]`);
      const solid = () => el.evaluate((e) => { e.scrollIntoView({ block: "center" }); let o = 1; for (let p = e; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity); return o; }).catch(() => 0);
      // Scenes fade in as they scroll into view; one still fading is not kept.
      await solid();
      await page.waitForTimeout(900);
      if (await solid() < 0.97) { await page.waitForTimeout(1500); if (await solid() < 0.97) continue; }
      // Pieces often hang over the edge of their box, so the photograph takes them in too.
      const clip = await el.evaluate((e) => {
        const r = e.getBoundingClientRect();
        let [l, t, x, b] = [r.left, r.top, r.right, r.bottom];
        for (const c of e.querySelectorAll("*")) {
          const q = c.getBoundingClientRect();
          const s = getComputedStyle(c);
          if (q.width < 4 || q.height < 4 || s.visibility === "hidden" || Number(s.opacity) < 0.05 || q.width > r.width * 1.3 || q.height > r.height * 1.3) continue;
          l = Math.min(l, q.left); t = Math.min(t, q.top); x = Math.max(x, q.right); b = Math.max(b, q.bottom);
        }
        const grow = (edge, far, most) => (far < edge ? Math.max(far, edge - most) : Math.min(far, edge + most));
        l = Math.max(0, grow(r.left, l, r.width * 0.4) - 8); x = Math.min(innerWidth, grow(r.right, x, r.width * 0.4) + 8);
        t = Math.max(0, grow(r.top, t, r.height * 0.3) - 8); b = Math.min(innerHeight, grow(r.bottom, b, r.height * 0.3) + 8);
        return { x: l, y: t, width: x - l, height: b - t };
      }).catch(() => null);
      await unpin();
      const shot = clip && clip.width > 100 && clip.height > 100 ? await page.screenshot({ type: "png", clip, animations: "disabled", timeout: 8000 }).catch(() => null) : null;
      const buf = shot && await trim(blank, shot);
      const look = buf && await inspect(blank, buf, 560);
      if (!look) continue;
      const id = `image-s${start + out.length + 1}`;
      fs.writeFileSync(path.join(dir, `${id}.png`), buf);
      out.push({ id, file: `assets/${id}.png`, alt: f.words, near: f.near, width: look.width, height: look.height, lum: look.lum, thumb: look.jpeg, scene: true });
    }
  } catch { /* the pictures found so far are kept */ } finally {
    await ctx.close();
  }
  return out;
}

/* ---------- Words ---------- */

const pageText = () => {
  const root = document.querySelector("main") || document.body;
  // The menu and footer repeat on every page and say nothing about this one.
  let copy = root.innerText || "";
  for (const e of root.querySelectorAll("header, nav, footer")) { const t = (e.innerText || "").trim(); if (t.length > 60 && t.length < copy.length * 0.6) copy = copy.split(t).join("\n"); }
  return { title: document.title, text: copy.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim(), links: [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.href.split("#")[0], text: a.innerText.trim().slice(0, 60) })) };
};

async function sitemap(origin) {
  const urls = new Set();
  const read = async (u, depth) => {
    const xml = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12_000) }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\s\]]+)/g)].map((m) => m[1]);
    if (/<sitemapindex/i.test(xml) && depth < 1) {
      const order = locs.sort((a, b) => /page|main|lp|landing/i.test(b) - /page|main|lp|landing/i.test(a)).slice(0, 4);
      await Promise.all(order.map((s) => read(s, depth + 1)));
    } else locs.forEach((l) => urls.add(l));
  };
  await read(`${origin}/sitemap.xml`, 0);
  return [...urls];
}

/* Pages with little a landing page can be written from: articles, recordings,
   events, sign-up forms and small print. */
const SKIP = /\/(blog|posts?|glossary|[\w-]*podcasts?|webinars?[\w-]*|[\w-]*events?(-archive)?|videos?|video-library|[\w-]*dinners?|careers?|jobs|legal|privacy[\w-]*|terms[\w-]*|cookies?[\w-]*|dpa|author|tag|category|help|docs|changelog|news|press|login|signin|sign-?up|status|thank-you|[\w-]*prompts[\w-]*|request[\w-]*|contact[\w-]*|book[\w-]*demo)(\/|$)|(official-rules|terms-conditions)|\.(pdf|zip|xml)$/i;

const WORDS = /^(page|pages|landing|create|make|build|rebuild|with|from|that|this|their|them|they|website|company|creatives?|about|people|site|show|real|have|only|uses?|what|works?|short|plain|words?|common|published|instead|already|linking|action|message|reader|specific|numbers?|quotes?|answers?|questions?|product|demo|request|lead|leads|form|forms)$/;
const stem = (w) => w.replace(/ies$/, "y").replace(/s$/, "");
const KINDS = [["price", /pricing|plans/, 5], ["proof", /customers?$|case-stud|customer-stor|reviews|why-/, 5], ["report", /(^|\/)(reports?|research|benchmarks?)(\/|$)/, 5], ["trust", /security|trust|compliance/, 4], ["connect", /integrations?$/, 4], ["compare", /alternative|-vs-|compare/, 3], ["product", /product|platform|features?|solutions?|how-it-works/, 3]];

/** What kind of page an address is, and how much it is worth reading. */
export function ratePage(url, asked, linked) {
  const p = new URL(url).pathname.toLowerCase().replace(/\/$/, "");
  const parts = p.split("/").filter(Boolean);
  const tokens = new Set(p.split(/[^a-z0-9]+/).filter(Boolean).map(stem));
  const [kind, , worth] = KINDS.find(([, re]) => re.test(p)) || ["other", null, 0];
  // The request names what is wanted, but two matching words are enough to settle it.
  const named = Math.min(2, [...asked].filter((w) => tokens.has(w)).length) * 3;
  return { kind, score: worth + named + (linked ? 1 : 0) - Math.max(0, parts.length - 2) };
}

/** Most useful pages first, and never more than three of one kind in a row of picks. */
export function pickPages(urls, request, root, { company = "", linked = new Set() } = {}) {
  const own = new Set([stem(company.toLowerCase()), stem(root.split(".")[0])]);
  const asked = new Set((request.toLowerCase().replace(/https?:\/\/\S+/g, " ").match(/[a-z]{4,}/g) || []).filter((w) => !WORDS.test(w)).map(stem).filter((w) => !own.has(w)));
  const list = [...new Set(urls.map((u) => u.split(/[?#]/)[0].replace(/\/$/, "")))]
    .filter((u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, "") === root && x.pathname.length > 1 && !SKIP.test(x.pathname); } catch { return false; } })
    .map((u) => ({ u, ...ratePage(u, asked, linked.has(u)) }))
    .sort((a, b) => b.score - a.score);
  // One kind of page must not crowd out the rest: the fourth of a kind waits its turn.
  const seen = new Map();
  const first = [], later = [];
  for (const x of list) {
    const n = (seen.get(x.kind) || 0) + 1;
    seen.set(x.kind, n);
    (x.kind !== "other" && n > 3 ? later : first).push(x.u);
  }
  return [...first, ...later];
}

/* ---------- All of it ---------- */

export async function readSite({ domain, pageUrl, request, dir, browser, log }) {
  const assets = path.join(dir, "assets");
  fs.mkdirSync(assets, { recursive: true });
  const ctx = await browser.newContext({ locale: "en-US", userAgent: UA, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  let res = null;
  for (const u of [`https://${domain}/`, `https://www.${rootOf(domain)}/`]) {
    res = await page.goto(u, { waitUntil: "domcontentloaded", timeout: 35_000 }).catch(() => null);
    if (res?.ok()) break;
  }
  if (!res?.ok()) throw new Error(`Could not open ${domain} (${res ? `it answered ${res.status()}` : "no answer"}). Some sites refuse automated visits.`);
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await settle(page);
  const home = await page.evaluate(pageText);
  if (/just a moment|attention required|security checkpoint|verify you are human/i.test(`${home.title} ${home.text.slice(0, 300)}`) || home.text.length < 200) throw new Error(`${domain} showed a bot check instead of its home page, so there is nothing to read.`);
  const origin = new URL(page.url()).origin;
  const root = rootOf(origin);
  const m = await page.evaluate(measure);
  const tokens = await tokensFrom(m);
  log(`Colours ${tokens.primary} on ${tokens.background}, ${tokens.headingFont.theirs} headings${tokens.headingFont.exact ? "" : ` (using ${tokens.headingFont.family})`}, ${tokens.buttonRadius === 999 ? "pill" : `${tokens.buttonRadius}px`} buttons`);
  const logos = await grabLogos(page, ctx, assets, log);
  const { pictures, logos: customers } = await grabPictures(page, ctx, assets);
  const shot = await page.screenshot({ type: "jpeg", quality: 70 }).catch(() => null);

  const links = home.links.map((l) => l.href);
  const map = await sitemap(origin);
  const candidates = pickPages([...links, ...map], request, root, { company: m.siteName, linked: new Set(links.map((l) => l.split(/[?#]/)[0].replace(/\/$/, ""))) });
  const want = [...new Set([pageUrl, ...candidates.slice(0, pageUrl ? 10 : 11)].filter(Boolean))];
  const pages = [{ url: `${origin}/`, title: home.title, text: home.text.slice(0, 12_000) }];
  // Product scenes come from the page being rebuilt first, then the home page.
  const scenes = (async () => {
    const first = pageUrl ? await grabScenes(browser, pageUrl, assets, 0, 8) : [];
    const second = await grabScenes(browser, `${origin}/`, assets, first.length, pageUrl ? 5 : 8);
    return [...first, ...second];
  })();
  await Promise.all(want.map(async (u, i) => {
    const p = await ctx.newPage();
    try {
      const r = await p.goto(u, { waitUntil: "domcontentloaded", timeout: 25_000 });
      if (!r?.ok()) { if (u === pageUrl) throw new Error(`it answered ${r?.status()}`); return; }
      await p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
      const t = await p.evaluate(pageText);
      if (t.text.length > 200) pages[i + 1] = { url: u, title: t.title, text: t.text.slice(0, u === pageUrl ? 14_000 : 7000), rebuild: u === pageUrl };
      if (u === pageUrl) { await settle(p, 40); pictures.push(...(await grabPictures(p, ctx, assets, pictures.length)).pictures); }
    } catch (e) {
      if (u === pageUrl) throw new Error(`Could not open the page to rebuild, ${u}: ${e.message.split("\n")[0]}`);
    } finally {
      await p.close();
    }
  }));
  const read = pages.filter(Boolean);
  pictures.unshift(...await scenes);
  log(`${logos.length ? "Logo, " : ""}${pictures.length} pictures (${pictures.filter((x) => x.scene).length} photographed from the page), ${customers.length} small logos shown on the site`);
  log(`Read ${read.length} pages of ${new Set([...map, ...links]).size || read.length}`);
  const cta = m.buttons.filter((b) => b.head || b.top < 900).map((b) => b.text).filter((t) => /demo|start|try|free|sign|book|contact|talk/i.test(t))[0];
  const ctaLink = cta && home.links.find((l) => l.text === cta)?.href;
  await ctx.close();
  const foot = new Map();
  for (const l of home.links) if (l.text && l.text.length < 32 && rootOf(l.href) === root && /privacy|terms|about|careers|contact|security|customers|pricing|integrations|legal/i.test(l.text) && !foot.has(l.text.toLowerCase())) foot.set(l.text.toLowerCase(), l);
  return { links: [...foot.values()].slice(0, 12), origin, domain: root, title: m.siteName || home.title, tokens, logos, pictures, customers, shot, pages: read, sitePages: candidates.slice(0, 60), cta: cta ? { label: cta, href: ctaLink || `${origin}/` } : null };
}
