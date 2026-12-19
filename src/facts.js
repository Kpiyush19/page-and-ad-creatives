/* Nothing unproved leaves the tool. Every number is looked up in what the
   company published, then Claude checks each claim against the fact list. */
import { askJson, data } from "./claude.js";
import { flat } from "./strategy.js";

const norm = (s) => s.replace(/,(?=\d{3})/g, "").replace(/\.0+$/, "");
const numbers = (s) => (String(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => norm(n.replace(/,$/, "")));

/** Numbers in the text that appear nowhere in the sources. */
export function unknownNumbers(text, sources) {
  const known = new Set(numbers(sources));
  return [...new Set(numbers(text))].filter((n) => !known.has(n) && !(/^\d$/.test(n)) && n !== String(new Date().getFullYear()));
}

const tight = (s) => flat(s).replace(/\s+/g, "");

/** Is this quote in the sources word for word, as whole sentences or clauses?
    Spacing is not wording, so "meetings,over" and "meetings, over" are the same.
    A quote that starts or stops in the middle of a clause has been cut, and is not. */
export function whole(quote, sources) {
  const src = tight(String(sources).replace(/\n/g, " ¶ "));
  const q = tight(String(quote).replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, "")).replace(/[.,!?]+$/, "");
  const edge = /[.!?:;,"'¶()\-]/;
  for (let i = src.indexOf(q); i >= 0; i = src.indexOf(q, i + 1)) {
    const before = src[i - 1], after = src[i + q.length];
    if ((!before || edge.test(before)) && (!after || edge.test(after))) return true;
  }
  return false;
}

/** Quotes on the page that are not word for word what the company published. */
export async function wrongQuotes(page, html, sources) {
  const list = await page.evaluate((h) => [...new DOMParser().parseFromString(h, "text/html").querySelectorAll("blockquote,q")].map((e) => { e.querySelectorAll("cite,footer,figcaption,mark").forEach((x) => x.remove()); return e.textContent; }), html);
  return list.map((q) => q.replace(/\s+/g, " ").replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, "")).filter((q) => q.length > 8 && !whole(q, sources));
}

export const sourcesOf = (run) => [run.pages.map((p) => p.text).join("\n"), run.facts.map((f) => f.claim).join("\n"), run.ownAds.map((a) => `${a.headline} ${a.body}`).join("\n")].join("\n");

export const checkClaims = (run, items) => askJson({
  system: `You check marketing copy against what the company has actually published. You get the fact list, the company's own pages, and pieces of copy with ids.
Flag only wording that states something checkable and is not supported: a number, customer, quote, price, award, feature, guarantee or comparison that the sources do not say, or that is stronger than they say. A number is also unsupported when the copy attaches it to something other than what the source measured or compared, or presents the source's example or estimate as a result. Opinions, questions, calls to action and plain descriptions of the buyer's problem are fine.
Answer with only JSON: [{"id": "<id of the piece>", "find": "<the exact unsupported words, copied character for character from one line of the copy>", "replace": "<a supported version of about the same length, or the same words toned down>", "reason": "<a few words>"}]
An empty list is fine. ${"No em dashes."}`,
  parts: [data("facts", run.facts.map((f) => `${f.claim} (${f.url})`).join("\n")), data("pages", run.pages.map((p) => `${p.url}\n${p.text}`).join("\n\n").slice(0, 140_000)),
    ...items.map((i) => data(i.id, i.text))],
});

/** Replace words in a section's HTML without touching its tags. */
export const replaceText = (page, html, find, replace) => page.evaluate(({ html, find, replace }) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  const walk = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
  let hit = false;
  while (walk.nextNode()) { const n = walk.currentNode; const t = n.nodeValue.replace(/\s+/g, " "); if (t.includes(find)) { n.nodeValue = t.split(find).join(replace); hit = true; } }
  return hit ? d.body.innerHTML : null;
}, { html, find: find.replace(/\s+/g, " ").trim(), replace });

export const textOf = (page, html) => page.evaluate((html) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("svg,mark[data-todo]").forEach((e) => e.remove());
  d.querySelectorAll("p,li,h1,h2,h3,h4,div,summary,td,th,tr,a,figcaption,cite").forEach((e) => e.append("\n"));
  return d.body.textContent.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}, html);

export const copyOf = (c) => [c.eyebrow, c.headline, c.sub, c.stat, c.source, ...(c.points || []), c.left?.title, ...(c.left?.items || []), c.right?.title, ...(c.right?.items || []), ...(c.cards || []).flatMap((x) => [x.headline, x.sub, x.stat]), c.post, c.title].filter(Boolean).join("\n");

export function replaceIn(value, find, replace) {
  if (typeof value === "string") return value.split(find).join(replace);
  if (Array.isArray(value)) return value.map((v) => replaceIn(v, find, replace));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ["id", "layout", "tone", "picture", "evidence", "facts"].includes(k) ? v : replaceIn(v, find, replace)]));
  return value;
}
export { flat };
