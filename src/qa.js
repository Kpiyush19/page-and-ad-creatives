/* Looks at the finished page: measured checks first, then Claude looks at the
   screenshots and says which sections to redo. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { askJson } from "./claude.js";
import { settle } from "./browser.js";

const problems = () => {
  const out = [];
  const W = document.documentElement.clientWidth;
  const where = (e) => e.closest("[data-section]")?.id || "page";
  const name = (e) => `<${e.tagName.toLowerCase()}> "${(e.innerText || e.alt || "").trim().slice(0, 40)}"`;
  if (document.documentElement.scrollWidth > W + 1) out.push({ section: "page", problem: `The page scrolls sideways by ${document.documentElement.scrollWidth - W}px` });
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (v) => { g.clearRect(0, 0, 1, 1); g.fillStyle = v; g.fillRect(0, 0, 1, 1); const p = g.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2], p[3] / 255]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const seen = new Set();
  const say = (e, problem) => { const k = `${where(e)}|${problem.replace(/\d+/g, "")}|${name(e)}`; if (!seen.has(k)) { seen.add(k); out.push({ section: where(e), problem }); } };
  for (const e of document.querySelectorAll("[data-section] *")) {
    if (!e.checkVisibility()) continue; // a closed menu or answer
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || s.opacity === "0") continue;
    if (e.tagName === "IMG") { if (e.complete && !e.naturalWidth) say(e, `Broken picture ${e.getAttribute("src")}`); continue; }
    const text = [...e.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue.trim()).map((n) => n.nodeValue.trim()).join(" ");
    if (!text) continue;
    let clip = false;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (/auto|scroll/.test(o) || (/hidden|clip/.test(o) && !p.hasAttribute("data-section"))) { clip = true; break; } }
    if (!clip && (r.right > W + 2 || r.left < -2)) say(e, `${name(e)} runs off the screen`);
    if (e.scrollWidth > e.clientWidth + 2 && /hidden|clip/.test(s.overflowX)) say(e, `${name(e)} is cut off`);
    if (parseFloat(s.fontSize) < 12) say(e, `${name(e)} is only ${s.fontSize}`);
    let bg = [255, 255, 255], stack = [], known = true;
    for (let p = e; p; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.backgroundImage !== "none") { known = false; break; } const c = rgba(ps.backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] > 0.99) break; } }
    if (!known) continue;
    for (const c of stack.reverse()) bg = bg.map((v, i) => v * (1 - c[3]) + c[i] * c[3]);
    const c = rgba(s.color);
    const fg = bg.map((v, i) => v * (1 - c[3]) + c[i] * c[3]);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const big = parseFloat(s.fontSize) >= 24 || !!e.closest("[data-button]");
    if (ratio < (big ? 2.95 : 4.4)) say(e, `${name(e)} is hard to read (contrast ${ratio.toFixed(1)})`);
  }
  for (const s of document.querySelectorAll("[data-section]")) if (s.getBoundingClientRect().height < 30) out.push({ section: s.id, problem: "The section is empty" });
  return out;
};

export async function look(dir, browser, { shots = true } = {}) {
  const found = { desktop: [], phone: [] };
  const pics = {};
  fs.mkdirSync(path.join(dir, "screenshots"), { recursive: true });
  await Promise.all([["desktop", 1440, 900], ["phone", 390, 844]].map(async ([kind, width, height]) => {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.join(dir, "index.html")).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await settle(page, 30);
    found[kind] = await page.evaluate(problems);
    if (shots) {
      // A sticky header would sit on top of every section picture.
      await page.addStyleTag({ content: "[data-section=header]{position:static!important}" });
      fs.writeFileSync(path.join(dir, "screenshots", `${kind}.png`), await page.screenshot({ fullPage: true }));
      pics[kind] = [];
      for (const h of await page.locator("[data-section]").all()) {
        const b = await h.screenshot({ type: "jpeg", quality: 72, scale: "css" }).catch(() => null);
        if (b) pics[kind].push({ id: await h.getAttribute("id"), jpeg: b });
      }
    }
    await ctx.close();
  }));
  return { found, pics, list: [...found.desktop.map((p) => ({ ...p, at: "desktop" })), ...found.phone.map((p) => ({ ...p, at: "phone" }))] };
}

export const review = ({ plan, pics, home, brand }) => askJson({
  system: `You are a strict design lead checking a landing page before a customer sees it. You see the company's own home page first, then each section of the new page on desktop, then on a phone.
Look for: things that look broken, crowded, misaligned or half empty; text too small or cut; huge gaps; pictures stretched, tiny or repeated; a section that looks like a stock template or unlike the company's own site; weak hierarchy in the hero; repeated points; anything awkward on the phone.
Ignore <mark> placeholders in square brackets: they are there on purpose.
Answer with only JSON: {"verdict": "<one or two sentences>", "fixes": [{"section": "<section id>", "fix": "<exactly what to change in the layout or words, specific enough to act on>"}]}
Only real problems that a customer would notice, worst first, at most 5 sections, one entry per section. An empty list is fine. Each section keeps the pictures it has: do not ask to crop, swap, move or add any. Do not ask for new facts or customers.`,
  parts: [`Company: ${brand}. Sections: ${plan.sections.map((s) => `${s.id} (${s.tone})`).join(", ")}`, home && "The company's own home page:", home && { image: home },
    ...pics.desktop.flatMap((p) => [`Desktop, #${p.id}`, { image: p.jpeg }]), ...pics.phone.filter((p) => p.jpeg.length < 1_500_000).flatMap((p) => [`Phone, #${p.id}`, { image: p.jpeg }])],
});
