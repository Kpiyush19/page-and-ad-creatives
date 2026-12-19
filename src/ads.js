/* Live ads for a company, from LinkedIn, Meta and Google.

   With SERPAPI_KEY set, all three come from SerpApi and answers are kept for a
   week, so a repeat run costs no searches. Without a key, LinkedIn's and
   Google's public ad pages are read directly; Meta is skipped. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CACHE, SERPAPI_KEY } from "./env.js";
import { UA } from "./browser.js";

export const searches = { used: 0, cached: 0 };
const WEEK = 7 * 864e5;

const hide = (s) => (SERPAPI_KEY ? String(s).split(SERPAPI_KEY).join("[key]") : String(s));

export async function serp(params) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== "").sort());
  const file = path.join(CACHE, "serpapi", `${createHash("sha1").update(q.toString()).digest("hex")}.json`);
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < WEEK) {
    searches.cached += 1;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }
  let json;
  try {
    const res = await fetch(`https://serpapi.com/search.json?${q}&api_key=${encodeURIComponent(SERPAPI_KEY)}`, { signal: AbortSignal.timeout(90_000) });
    json = await res.json().catch(() => ({ error: `SerpApi answered ${res.status}` }));
    if (!res.ok && !json.error) json.error = `SerpApi answered ${res.status}`;
  } catch (e) {
    throw new Error(hide(e.message));
  }
  // "No results" comes back as an error and is a real, cacheable answer.
  if (json.error && !/hasn't returned any results|no results/i.test(json.error)) throw new Error(hide(json.error));
  searches.used += 1;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, hide(JSON.stringify(json)));
  return json;
}

/* ---------- Is this advertiser the company we mean? ---------- */

const SUFFIX = /\b(inc|llc|ltd|limited|gmbh|corp|corporation|co|plc|pty|bv|sas|the|official|hq)\b/g;
const words = (s) => String(s || "").toLowerCase().replace(/[.,'’()|]/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
const squash = (s) => words(s).replace(/[^a-z0-9]/g, "");
export const rootOf = (domain) => String(domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase();
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

/** "Toast, Inc." is Toast; "Toastmasters" and "Toast Masters" are not. */
export function sameCompany(advertiser, { name, domain }) {
  const a = squash(advertiser);
  if (!a) return false;
  const r = rootOf(domain);
  return a === squash(name) || (!!r && (a === squash(r.split(".")[0]) || a === squash(r)));
}
const landsOn = (url, domain) => { const h = hostOf(url); const r = rootOf(domain); return !!h && !!r && (h === r || h.endsWith(`.${r}`)); };

const clean = (s) => String(s || "").replace(/\{\{[^}]+\}\}/g, "").replace(/\s+/g, " ").trim();
const day = (v) => { if (!v) return null; const d = new Date(typeof v === "number" ? v * 1000 : v); return Number.isNaN(+d) ? null : d.toISOString().slice(0, 10); };

/* ---------- SerpApi ---------- */

async function linkedinSerp(co) {
  const out = [];
  let token;
  for (let i = 0; i < 2; i++) {
    const j = await serp({ engine: "linkedin_ad_library", advertiser: co.name, next_page_token: token });
    out.push(...(j.ads || []));
    token = j.serpapi_pagination?.next_page_token;
    if (!token) break;
  }
  return out.filter((a) => sameCompany(a.advertiser?.name, co)).map((a) => ({
    platform: "LinkedIn", advertiser: a.advertiser?.name, body: clean(a.snippet), headline: clean(a.headline),
    image: a.image || a.carousel_cards?.[0]?.image || null, link: a.details_link, format: a.format || null,
  }));
}

async function metaSerp(co) {
  const j = await serp({ engine: "meta_ad_library", q: co.name, country: "ALL", active_status: "active" });
  return (j.ads || []).filter((a) => sameCompany(a.page_name, co) || landsOn(a.link, co.domain)).map((a) => {
    const card = a.cards?.[0] || {};
    const image = a.images?.[0]?.resized_image || a.images?.[0]?.original_image || card.resized_image || card.original_image || a.videos?.[0]?.video_preview_image || card.video_preview_image || null;
    const body = typeof a.body === "string" ? a.body : a.body?.text;
    return {
      platform: "Meta", advertiser: a.page_name, body: clean(body || card.body), headline: clean(a.title || card.title),
      image, link: a.details_link, format: a.display_format || null, landing: a.link || card.link || null, firstShown: day(a.start_date), cta: a.call_to_action || null,
    };
  });
}

async function googleSerp(co) {
  const j = await serp({ engine: "google_ads_transparency_center", text: rootOf(co.domain), num: 40 });
  return (j.ad_creatives || []).map((a) => ({
    platform: "Google", advertiser: a.advertiser, body: "", headline: "", image: a.image || (/\.(png|jpe?g|webp|gif)|simgad|googlesyndication/.test(a.link || "") ? a.link : null),
    link: a.details_link, format: a.format || null, firstShown: day(a.first_shown), lastShown: day(a.last_shown), days: a.total_days_shown || null,
  }));
}

/* ---------- Reading the public pages directly ---------- */

async function linkedinPage(ctx, co) {
  const page = await ctx.newPage();
  try {
    await page.goto(`https://www.linkedin.com/ad-library/search?accountOwner=${encodeURIComponent(co.name)}&countries=ALL`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForSelector('a[href*="/ad-library/detail/"]', { timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, 20_000); await page.waitForTimeout(1200); }
    const raw = await page.evaluate(() => {
      const seen = new Map();
      document.querySelectorAll('a[href*="/ad-library/detail/"]').forEach((a) => {
        const id = a.href.match(/detail\/(\d+)/)?.[1];
        if (!id || seen.has(id)) return;
        const card = a.closest("li") || a.parentElement?.parentElement || a;
        const img = [...card.querySelectorAll("img")].map((i) => i.src).find((s) => s && !/company-logo|data:/.test(s));
        seen.set(id, { id, text: (card.innerText || "").trim(), image: img || null, video: !!card.querySelector("video") });
      });
      return [...seen.values()];
    });
    return raw.map((a) => {
      const parts = a.text.replace(/\nView details\s*$/, "").split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
      const body = parts.slice(parts[1] === "Promoted" ? 2 : 1);
      return { platform: "LinkedIn", advertiser: parts[0]?.split("\n")[0], body: clean(body[0]), headline: clean(body.slice(1).join(" ")), image: a.image, link: `https://www.linkedin.com/ad-library/detail/${a.id}`, format: a.video ? "video" : a.image ? "image" : "text" };
    }).filter((a) => sameCompany(a.advertiser, co));
  } finally {
    await page.close();
  }
}

async function googlePage(ctx, co) {
  const page = await ctx.newPage();
  const found = new Map();
  page.on("response", async (r) => {
    if (!/SearchService\/SearchCreatives/.test(r.url())) return;
    try { for (const a of JSON.parse(await r.text())["1"] || []) found.set(a["2"], a); } catch { /* not JSON */ }
  });
  try {
    await page.goto(`https://adstransparency.google.com/?region=anywhere&domain=${encodeURIComponent(rootOf(co.domain))}`, { waitUntil: "networkidle", timeout: 40_000 }).catch(() => {});
    return [...found.values()].map((a) => ({
      platform: "Google", advertiser: a["12"] || "", body: "", headline: "",
      image: a["3"]?.["3"]?.["2"]?.match(/src="([^"]+)"/)?.[1] || null,
      link: `https://adstransparency.google.com/advertiser/${a["1"]}/creative/${a["2"]}?region=anywhere`,
      format: { 1: "text", 2: "image", 3: "video" }[a["4"]] || null,
      firstShown: day(Number(a["6"]?.["1"]) || null), lastShown: day(Number(a["7"]?.["1"]) || null),
    }));
  } finally {
    await page.close();
  }
}

/* ---------- One company ---------- */

/** Returns { ads, notes }: every source is tried, and what failed is said. */
export async function adsFor(co, { browser, log = () => {} }) {
  const notes = [];
  let sources;
  let ctx;
  if (SERPAPI_KEY) {
    sources = { LinkedIn: () => linkedinSerp(co), Meta: () => metaSerp(co), Google: () => googleSerp(co) };
  } else {
    ctx = await browser.newContext({ locale: "en-US", userAgent: UA, viewport: { width: 1400, height: 2400 } });
    sources = { LinkedIn: () => linkedinPage(ctx, co), Google: () => googlePage(ctx, co) };
  }
  if (!co.domain) delete sources.Google;
  const names = Object.keys(sources);
  const got = await Promise.allSettled(names.map((n) => sources[n]()));
  await ctx?.close();
  const ads = [];
  const seen = new Set();
  got.forEach((r, i) => {
    if (r.status === "rejected") { notes.push(`${names[i]} could not be read for ${co.name}: ${r.reason.message.split("\n")[0]}`); return; }
    for (const a of r.value) {
      // The same ad often runs many times; keep one of each.
      const key = `${a.platform}|${(a.body + a.headline).toLowerCase().slice(0, 160) || a.image || a.link}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ads.push({ ...a, company: co.name });
    }
  });
  const by = names.map((n) => `${ads.filter((a) => a.platform === n).length} ${n}`).join(", ");
  log(`${co.name}: ${by}`);
  return { ads, notes };
}

/** Ads worth reading closely: those with words first, then those with a picture. */
export const worthReading = (ads, n) => [...ads].sort((a, b) => ((b.body + b.headline ? 2 : 0) + (b.image ? 1 : 0)) - ((a.body + a.headline ? 2 : 0) + (a.image ? 1 : 0))).filter((a) => a.body || a.headline || a.image).slice(0, n);
