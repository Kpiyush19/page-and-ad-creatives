/* From a prompt to a plan: who the company is, what its ads and its
   competitors' ads say, what can be proved, and what to build. */
import { ask, askJson, data } from "./claude.js";
import { dataUrl, inspect } from "./browser.js";

const PLAIN = "Write plain, specific English for the buyer. No buzzwords, no exclamation marks, no em dashes, no \"not just X but Y\".";

/* ---------- The prompt ---------- */

export const readPrompt = (prompt) => askJson({
  effort: "low",
  system: `A marketer typed one request for a landing page and ad creatives. Work out which company it is for.
Answer with only JSON: {"name": "<company name as its customers say it>", "domain": "<its main website domain, like avoma.com>", "pageUrl": "<a specific page address in the request that should be rebuilt, else null>", "competitors": ["<competitors named in the request>"], "request": "<what they want built, in one sentence, keeping their words>", "sure": <false if you are guessing which company or domain is meant>}
If several companies share the name, pick the one the request fits. Never make up a domain: use null when you do not know it.`,
  parts: prompt,
  check: (j) => { if (!j.name && !j.domain) throw new Error("no company"); },
});

/** Names alone are not enough: Google's ads are found by website. */
export const findDomains = (name, names) => askJson({
  effort: "low",
  system: `Give the main website domain of each company named. They all compete with ${name}, so if a name is shared, pick the one that does. Use null when you do not know it; never guess.
Answer with only JSON, in the same order: [{"name": "<the name its customers use>", "domain": "<like gong.io>"}]`,
  parts: names.join("\n"),
  check: (j) => { if (!Array.isArray(j)) throw new Error("no list"); },
});

export const nameCompetitors = (name, site) => askJson({
  effort: "low",
  system: `Name the three companies a buyer is most likely to compare this one with. Prefer those its own site compares itself to, then the best known direct competitors. Companies that sell the same kind of product to the same buyer, not partners or integrations.
Answer with only JSON: [{"name": "...", "domain": "...", "why": "<a few words>"}]`,
  parts: [`Company: ${name} (${site.domain})`, data("site", site.pages.slice(0, 3).map((p) => p.text.slice(0, 4000)).join("\n\n")), data("pages", site.sitePages.join("\n"))],
});

/* ---------- Ads ---------- */

export const LABELS = {
  format: ["text", "single image", "carousel", "video", "document", "event"],
  visual: ["product screenshot", "person", "illustration", "text on background", "chart or number", "logo or badge", "none"],
  message: ["pain", "outcome", "feature", "comparison", "offer", "event or content", "brand"],
  style: ["plain", "bold", "photographic", "playful", "technical"],
  proof: ["none", "number", "named customer", "quote", "review badge"],
  offer: ["none", "demo", "free trial", "download", "event", "pricing", "learn more"],
};

export async function loadThumbs(ads, browser, max = 420) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await Promise.all(ads.map(async (a) => {
    if (!a.image) return;
    const r = await ctx.request.get(a.image, { timeout: 15_000 }).catch(() => null);
    if (r?.ok()) a.bytes = await r.body();
  }));
  for (const a of ads) {
    if (a.bytes && dataUrl(a.bytes)) { const l = await inspect(page, a.bytes, max); if (l && l.width > 60) a.thumb = l.jpeg; }
    delete a.bytes;
  }
  await ctx.close();
}

export async function tagAds(ads) {
  const batches = [];
  for (let i = 0; i < ads.length; i += 14) batches.push(ads.slice(i, i + 14));
  const system = `You label ads so they can be counted. Use only these labels:
${Object.entries(LABELS).map(([k, v]) => `${k}: ${v.join(" | ")}`).join("\n")}
"proof" is what the ad itself shows. A number only counts as proof when it is a result or a customer count.
"says" is the ad's own main line: the headline or the words in the picture, copied exactly, up to 120 characters.
Answer with only a JSON array: [{"id": "...", "format": "...", "visual": "...", "message": "...", "style": "...", "proof": "...", "offer": "...", "says": "..."}]`;
  const done = await Promise.allSettled(batches.map((b) => askJson({
    system, effort: "low",
    parts: b.flatMap((a) => [data(a.id, { company: a.company, platform: a.platform, format: a.format, text: a.body, headline: a.headline }), a.thumb && { image: a.thumb }]),
  })));
  const tags = new Map(done.flatMap((d) => (d.status === "fulfilled" && Array.isArray(d.value) ? d.value : [])).map((t) => [t.id, t]));
  for (const a of ads) {
    const t = tags.get(a.id);
    if (!t) continue;
    a.tags = Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, v.includes(t[k]) ? t[k] : null]));
    a.says = String(t.says || "").slice(0, 160);
  }
}

/** Plain counts, done in code so they are right. */
export function countTags(ads) {
  const tagged = ads.filter((a) => a.tags);
  const out = { total: tagged.length };
  for (const k of Object.keys(LABELS)) {
    const c = {};
    for (const a of tagged) if (a.tags[k]) c[a.tags[k]] = (c[a.tags[k]] || 0) + 1;
    out[k] = Object.fromEntries(Object.entries(c).sort((a, b) => b[1] - a[1]));
  }
  return out;
}

/* ---------- What can be proved ---------- */

const flat = (s) => String(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

/** Facts from the site. A fact whose quote is not on the page is dropped. */
export async function gatherFacts(name, site) {
  const list = await askJson({
    system: `You collect what a company says about itself, so a landing page can be written from it and nothing else.
Answer with only a JSON array of 30 to 60 items: [{"claim": "<one plain sentence>", "quote": "<the exact words on the page, 4 to 40 words, copied character for character from one line>", "url": "<the page it is on>", "kind": "stat" | "customer" | "quote" | "feature" | "price" | "award" | "integration" | "offer" | "comparison"}]
Put stats, named customers, customer quotes (with who said it in the claim), prices and awards first, then what the product does, what it connects to and how it keeps data safe. Copy numbers exactly. A number's claim says what was measured, over what time, and compared with what, exactly as the page does: "voice booked 3x more meetings than text chat", never "3x more meetings". If the page gives an example or an estimate, the claim says it is one. Skip slogans that say nothing.`,
    parts: [`Company: ${name}`, ...site.pages.map((p) => data(p.url, p.text))],
  });
  const text = flat(site.pages.map((p) => p.text).join("\n"));
  const kept = list.filter((f) => f?.claim && f.quote && text.includes(flat(f.quote)));
  return { facts: kept.map((f, i) => ({ id: `F${i + 1}`, ...f })), dropped: list.length - kept.length };
}

export async function describePictures(name, pictures, marks) {
  if (!pictures.length && !marks.length) return { pictures: [], marks: [] };
  const r = await askJson({
    effort: "low",
    system: `You sort pictures taken from a company's own website so they can be reused on its new landing page and ads.
Answer with only JSON: {"pictures": [{"id": "...", "kind": "product" | "person" | "illustration" | "chart" | "badge" | "decoration", "shows": "<what it shows, under 15 words>", "usable": <true if it is clear, complete and would look good on a landing page by itself>}], "marks": [{"id": "...", "company": "<the company the small logo belongs to>", "role": "customer" | "integration" | "award" | "unsure"}]}
For marks, judge the role from the heading they sit under. Only say "customer" when that heading says so.`,
    parts: [`Company: ${name}`, ...pictures.flatMap((p) => [p.scene ? `Picture ${p.id} (${p.width}x${p.height}), a product scene photographed from the page, near the heading "${p.near}". Words in it: "${p.alt}". Usable only if it is whole, bright enough to read and makes sense on its own` : `Picture ${p.id} (${p.width}x${p.height}), alt "${p.alt}", near the heading "${p.near}"`, { image: p.thumb }]), marks.length && data("marks", marks.map((m) => ({ id: m.id, alt: m.alt, heading: m.near })))],
  }).catch(() => ({ pictures: [], marks: [] }));
  const by = new Map([...(r.pictures || []), ...(r.marks || [])].map((x) => [x.id, x]));
  return {
    pictures: pictures.map(({ thumb, ...p }) => ({ ...p, ...by.get(p.id) })).filter((p) => p.usable && p.kind !== "decoration"),
    marks: marks.map(({ thumb, ...m }) => ({ ...m, ...by.get(m.id) })).filter((m) => (m.role === "customer" || m.role === "integration") && flat(m.company) !== flat(name)),
  };
}

/* ---------- Which page ---------- */

export const adLine = (a) => `${a.id} [${a.company}, ${a.platform}${a.tags ? `, ${a.tags.message}, proof: ${a.tags.proof}` : ""}${a.firstShown ? `, since ${a.firstShown}` : ""}] ${[a.headline, a.body].filter(Boolean).join(" | ") || a.says || "(picture only)"}`.slice(0, 420);

export const suggest = ({ company, request, rebuild, ownAds, theirAds, counts, facts, sitePages }) => askJson({
  system: `You help a marketer choose which landing page to build from what a company and its competitors are advertising right now.
Answer with only JSON:
{
  "summary": "<two or three sentences: who the company's ads speak to and what they promise>",
  "themes": [{"name": "<short>", "ads": ["<ad ids>"]}],
  "competitors": "<two or three sentences: what competitors' ads lean on, and what they leave out, using the counts given>",
  "pages": [{"title": "<the page, a few words>", "answers": ["<ids of the company's own ads it would serve>"], "against": ["<ids of competitor ads it takes a position against>"], "why": "<one or two sentences>", "angle": "<the one thing this page argues, in a sentence>", "audience": "<who it is for>", "kind": "new" | "rebuild", "url": "<the existing page it starts from, or null>"}],
  "pick": <index of the page that fits the marketer's request best>
}
3 to 5 pages. The picked page must do what the request asks. Use only ad ids you were given. If there are no ads, build from the site and leave the lists empty. Every angle must be something the facts can support. ${PLAIN}`,
  parts: [`Company: ${company.name} (${company.domain})\nRequest: ${request}`, rebuild && `They want this page rebuilt: ${rebuild}`,
    data("own ads", ownAds.map(adLine).join("\n") || "none found"), data("competitor ads", theirAds.map(adLine).join("\n") || "none found"),
    data("counts", counts), data("facts", facts.map((f) => `${f.id} (${f.kind}) ${f.claim}`).join("\n")), data("pages on the site", sitePages.join("\n"))],
  check: (j) => { if (!j.pages?.length) throw new Error("no pages suggested"); },
});

/* ---------- The page plan ---------- */

export const TONES = ["light", "soft", "dark", "brand"];

export const planPage = ({ brief, catalog, pictures, marks, rebuild }) => askJson({
  system: `You plan a landing page built from a library of stored sections. Each section has one job.
Answer with only JSON:
{
  "title": "<browser tab title, under 60 characters>",
  "description": "<meta description, under 155 characters>",
  "sections": [{"id": "<short id like hero, proof, faq>", "block": "<section name from the library>", "tone": "light" | "soft" | "dark" | "brand", "heading": "<the section's heading, final words; empty for header, footer and logo strips>", "job": "<what this section must get across, one or two sentences>", "facts": ["<fact ids it may use>"], "pictures": ["<picture or mark ids it shows>"]}]
}
Rules:
- 8 to 10 sections: one header, then a hero, and a footer last. The section before the footer is a call to action that repeats the main action. Use standalone hero layouts: the header is its own section, so a hero's built-in header is dropped.
- The hero heading answers the ads: someone who clicked should see the same promise, in under 12 words. Say what the product is in the hero.
- Choose sections whose layout suits the content there is. Testimonials only with a real quote from the facts. Logo strips only with marks that are customers, and at least four of them. Pricing only with real prices in the facts. No team sections.
- Put the strongest proof near the top. Vary the layouts and do not use one library section twice.
- Mostly light, with one or two soft sections and at most two dark or brand ones, never side by side. Header and footer follow the logo note.
- Each picture is used once. The hero gets the product picture that best shows the product doing what the page promises, at least 700px wide; with none that wide, choose a hero that works without a picture or puts it beside the words.
- Headings say something specific, and no two make the same point. ${PLAIN}`,
  parts: [brief, rebuild && data("the page being rebuilt", rebuild), data("section library", catalog),
    data("pictures", pictures.map((p) => `${p.id} ${p.kind}, ${p.width}x${p.height}: ${p.shows}`).join("\n") || "none"),
    data("marks", marks.map((m) => `${m.id} ${m.role}: ${m.company}`).join("\n") || "none")],
  check: (j) => { if (!(j.sections?.length >= 5)) throw new Error("plan too short"); },
});

/* ---------- The ads plan ---------- */

export const CREATIVE_SPEC = `Each creative is one JSON object: {"id": "<short-id>", "layout": "...", "tone": "light" | "soft" | "dark" | "brand", "eyebrow": "<up to 4 words, or empty>", "headline": "...", "sub": "<one short line, or empty>", "cta": "<2 or 3 words>", ...}
Layouts and their extra fields:
- "statement": words only. Headline up to 12 words.
- "product": headline up to 9 words beside a product picture. "picture": "<picture id of kind product or chart>".
- "proof": one big number or result. "stat": "<up to 8 characters, like 30%>", "source": "<where it comes from, a few words>". The headline says what the number means and starts in lower case, so number and headline read as one line.
- "before-after": "left": {"title": "...", "items": [3 short lines]}, "right": {"title": "...", "items": [3 short lines]}. Left is life without the product, never a named competitor.
- "list": "points": [3 to 5 lines, up to 7 words each].
- "carousel": "cards": [4 to 6 of {"headline": "...", "sub": "...", "stat": "<optional; its headline then starts in lower case and finishes the sentence>", "picture": "<optional picture id>"}]. The first card hooks, the last asks.
Optional on a creative or a card: "accent": "<two to four words copied exactly from its headline, shown in the company's accent style>". Use it only when told the company has one.`;

export const planCreatives = ({ brief, counts, pictures, accent }) => askJson({
  system: `You plan the ad creatives that lead to a landing page. The ad and the page make the same promise.
${CREATIVE_SPEC}
Also give each creative: "angle": "<what it argues>", "why": "<one sentence: why this format and angle, given what competitors run>", "evidence": ["<ids of the ads behind that>"], "facts": ["<fact ids it uses>"], "post": "<the text that runs above the picture, up to 300 characters>", "title": "<the line under the picture, up to 60 characters>".
Answer with only JSON: {"creatives": [5 of them, at least four different layouts, one of them a carousel], "search": {"headlines": [8 Google search headlines, 30 characters or fewer each], "descriptions": [4 descriptions, 90 characters or fewer each]}}
Rules:
- Use what competitors leave out, as the counts show. Never repeat a competitor's headline, layout or wording, and do not name competitors in the picture.
- Facts only from the fact list. No invented numbers, customers or quotes.
- Words on the picture must be readable on a phone: short. ${PLAIN}`,
  parts: [brief, data("counts of competitor ads", counts), data("pictures", pictures.map((p) => `${p.id} ${p.kind}, ${p.width}x${p.height}: ${p.shows}`).join("\n") || "none"),
    accent && "This company sets one phrase of each headline in an accent style. Give every creative, and every carousel card, an \"accent\"."],
  check: (j) => { if (!j.creatives?.length) throw new Error("no creatives planned"); },
});

/** Everything the writers may use, in one block. */
export const makeBrief = ({ company, request, page, ownAds, theirAds, facts, cta, logo }) => [
  `Company: ${company.name} (${company.domain})`,
  `Request: ${request}`,
  `Page: ${page.title}. Angle: ${page.angle} For: ${page.audience}`,
  `Main action: "${cta.label}" linking to ${cta.href}`,
  `Logo: ${logo ? (logo.needs === "dark" ? "light coloured, so header and footer must be tone dark" : "dark or coloured, so it sits on light or soft tones") : "none found, write the name as text"}`,
  data("own ads this page answers", ownAds.filter((a) => !page.answers?.length || page.answers.includes(a.id)).map(adLine).join("\n") || "none"),
  data("competitor ads it argues against", theirAds.filter((a) => page.against?.includes(a.id)).map(adLine).join("\n") || "none"),
  data("facts, the only claims allowed", facts.map((f) => `${f.id} (${f.kind}) ${f.claim}${f.kind === "quote" ? ` Exact words: "${f.quote}"` : ""}`).join("\n")),
].join("\n\n");

export { ask, flat, PLAIN };
