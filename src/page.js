/* Builds the page: each stored section is rewritten for this company, then
   cleaned, joined and compiled with Tailwind. */
import fs from "node:fs";
import path from "node:path";
import { ask, data, readHtml } from "./claude.js";
import { ROOT } from "./env.js";
import { compile, fontLink } from "./theme.js";
import { PLAIN } from "./strategy.js";

const lib = JSON.parse(fs.readFileSync(path.join(ROOT, "blocks/efferd.json"), "utf8"));
// Left out: people grids, and sections that only work with their own scripts.
const OUT = /^(team-|faq-four|faq-five|footer-six|testimonial-five|pricing-four|contact-)/;
export const blocks = new Map(lib.blocks.filter((b) => !OUT.test(b.name)).map((b) => [b.name, b]));
export const catalog = [...blocks.values()].map((b) => `${b.name} [${b.category}] ${b.description}`).join("\n");

const ICONS = path.join(ROOT, "node_modules/lucide-static/icons");
const icon = (name) => {
  const f = path.join(ICONS, `${String(name).replace(/[^a-z0-9-]/g, "")}.svg`);
  return fs.readFileSync(fs.existsSync(f) ? f : path.join(ICONS, "check.svg"), "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/\n\s*/g, " ").trim();
};

const BTN = "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0";
const VARIANT = {
  primary: "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
  outline: "border-border bg-background text-foreground hover:bg-muted",
  secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
  ghost: "border-transparent text-foreground hover:bg-muted",
};
const SIZE = { sm: "h-9 px-4 text-sm", md: "h-11 px-5 text-base", lg: "h-12 px-6 text-base" };

/* Runs in the page: makes a stored section short enough to rewrite well. */
export const shorten = (page, html) => page.evaluate((html) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  for (const s of d.querySelectorAll("svg")) {
    const name = [...s.classList].find((c) => /^lucide-(?!icon$)/.test(c))?.slice(7);
    if (!name && s.innerHTML.length < 260 && /absolute/.test(s.getAttribute("class") || "")) continue; // corner marks
    const i = d.createElement("i");
    i.setAttribute("data-icon", name || "circle");
    const size = (s.getAttribute("class") || "").split(/\s+/).filter((c) => /^(size|h|w|text|absolute|top|left|right|bottom|shrink)/.test(c)).join(" ");
    if (size) i.className = size;
    s.replaceWith(i);
  }
  for (const b of d.querySelectorAll('[data-slot="button"]')) {
    const c = b.getAttribute("class") || "";
    const v = /\bbg-primary\b/.test(c) ? "primary" : /\bborder-border|bg-background\b/.test(c) ? "outline" : /\bbg-secondary\b/.test(c) ? "secondary" : "ghost";
    const a = d.createElement("a");
    a.setAttribute("data-button", v);
    a.setAttribute("href", "#");
    a.innerHTML = b.innerHTML;
    b.replaceWith(a);
  }
  for (const e of d.body.querySelectorAll("*")) {
    for (const a of [...e.attributes]) if (/^(id|data-(bits|state|orientation|status|avatar|accordion|heading)|aria-(expanded|disabled|controls)|tabindex|loading|hidden)/.test(a.name)) e.removeAttribute(a.name);
    if (e.className && typeof e.className === "string") e.className = e.className.split(/\s+/).filter((c) => !/^(dark:|aria-|in-data-|has-data-|group-data-)/.test(c)).join(" ");
  }
  return d.body.innerHTML.replace(/\n\s*/g, " ");
}, html);

const WRITE = `You write one section of a landing page as HTML with Tailwind CSS v4 classes. You start from a stored section: keep its layout idea, its borders and its details, and fit it to this company and this content.

Answer with only the section's HTML in one \`\`\`html block. No <section> wrapper, no <html>, no scripts, no style tags, no style attributes.

Content
- The heading you are given is final. Write everything else from the brief. Replace every word and picture of the sample.
- Only claims from the facts list. Never invent a customer, quote, number, price or result. If the section needs something the facts do not have, write <mark data-todo>[what is needed]</mark> so it can be seen. That is only for a missing fact, in under 8 words: never for a picture, a link or a layout note. If a link is not known, use the main action or leave it out.
- A customer's words go inside <blockquote> and are copied exactly from the fact's "Exact words", in whole sentences, never shortened, cut mid-sentence or reworded. The person's name goes outside the blockquote. No headline that reads like a quote.
- A number keeps what it measured: what was counted, over what time, and compared with what, as its fact says. Never attach it to something else.
- Never say something about a named competitor that is not in the facts.
- Say each thing once, short. The other sections cover the rest.
- ${PLAIN}

Look
- Colours and fonts only through these names, never your own gradient, font or style attribute. Colours: background, foreground, card, muted, muted-foreground, primary, primary-foreground, primary-text, secondary, border. Example: bg-card, text-muted-foreground, border-border. For brand-coloured words and icons use text-primary-text. Never a hex value, a Tailwind palette colour, or a dark: class. The section's tone is already applied around it, so bg-background is right in every tone.
- Scale the sample up to a marketing page. Outer wrapper: mx-auto w-full max-w-6xl px-6 py-20 md:py-28 (header, footer and logo strips are tighter). Section headings text-3xl md:text-5xl leading-tight. Hero heading text-4xl md:text-6xl leading-[1.05]. Card titles text-lg or text-xl font-semibold. Body text-base or text-lg. Nothing under text-sm.
- Corners: rounded-lg, rounded-xl or rounded-2xl on cards and pictures.
- It must work at 390px wide: stack columns, let words wrap, nothing wider than the screen. Wide rows become cards or scroll inside their own box.
- No fixed heights on anything holding text. No empty decorative boxes. Every grid row is filled: match the column count to the number of items.

Parts
- Button: <a data-button="primary|outline|ghost" data-size="sm|md|lg" href="...">Label</a>. No classes for colour or shape on it. The main action is primary and uses the exact label and link in the brief.
- Icon: <i data-icon="lucide-name" class="size-5"></i>, a Lucide icon name that fits the words.
- Logo: <img data-logo class="h-7 w-auto"> in the header and footer only.
- Picture: <img data-picture="ID" alt="..." class="..."> with ids you were given for this section, and no others. Show all of it: w-full h-auto, never cropped, zoomed, rotated, or under anything, and never in a box that scrolls sideways: it shrinks to fit the screen. Do not show it wider than its real width. A product picture sits in a bordered rounded frame.
- Small company logo: <img data-picture="mark-ID" alt="Company" class="h-6 w-auto object-contain">.
- Opening and closing parts: <details><summary>...</summary>...</details>. The mobile menu works the same way, shown only below md.
- Links inside the page: href="#id" with the section ids you are given. No made-up links.`;

export async function writeSection({ brief, plan, section, pictures, marks, page, note, current, links, accent }) {
  const block = blocks.get(section.block);
  const base = current || await shorten(page, block.html);
  const mine = [...pictures, ...marks].filter((p) => section.pictures?.includes(p.id));
  const outline = plan.sections.map((s, i) => `${i + 1}. #${s.id} (${s.tone})${s.id === section.id ? " THIS ONE" : ""}: ${s.heading || s.job}`).join("\n");
  return readHtmlFrom([
    { text: brief, shared: true },
    { text: `The page, in order:\n${outline}` },
    { text: `Write section #${section.id}. Tone: ${section.tone}.\nHeading: ${section.heading || "(none)"}\nJob: ${section.job}\nFacts it may use: ${(section.facts || []).join(", ") || "any that fit"}` },
    { text: `Pictures for it: ${mine.map((p) => `${p.id} (${p.shows || p.company}${p.width ? `, ${p.width}x${p.height}` : ""})`).join("; ") || "none, so use no pictures"}` },
    { text: data(current ? "the section as it is now" : `stored section ${block.name}: ${block.description}`, base) },
    accent && !["header", "footer"].includes(block?.category) && { text: "This company sets one short phrase of each heading apart in its own accent style. In this section's main heading, wrap two to four words that carry the point in <em data-accent>...</em>. Once only, with no other emphasis, and without changing the heading's words. A full stop or comma right after the phrase goes inside the tag." },
    block?.category === "footer" && { text: "No street address, phone number or email unless it is in the facts. Leave them out rather than marking them as missing." },
    block?.category === "footer" && { text: links?.length ? `Real pages it may link to. Leave out anything not here rather than marking it as missing:\n${links.map((l) => `${l.text}: ${l.href}`).join("\n")}` : "Link only to this page's sections." },
    note && { text: `Change this and keep everything else as it is:\n${note}` },
  ]);
}
const readHtmlFrom = (parts) => ask({ system: WRITE, parts: parts.filter(Boolean).map((p) => p.text), parse: readHtml });

/* Runs in the page: turns what was written into safe, final HTML. */
export const finish = (page, html, ctx) => page.evaluate(({ html, ctx }) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,link,iframe,object,embed,form[action],meta,base").forEach((e) => (e.tagName === "FORM" ? e.removeAttribute("action") : e.remove()));
  for (const e of d.body.querySelectorAll("*")) {
    for (const a of [...e.attributes]) {
      // Colours and fonts come from the theme only, so nothing written inline is kept.
      if (/^on/i.test(a.name) || a.name === "style" || (/^(href|src|xlink:href)$/i.test(a.name) && /^\s*(javascript|data|vbscript):/i.test(a.value))) e.removeAttribute(a.name);
    }
  }
  const wants = new Set();
  for (const i of d.querySelectorAll("i[data-icon]")) wants.add(i.getAttribute("data-icon"));
  for (const b of d.querySelectorAll("[data-button]")) {
    const keep = (b.getAttribute("class") || "").split(/\s+/).filter((c) => /^((sm|md|lg|max-md|max-sm):)?(w-|mt-|mb-|ml-|mr-|self-|hidden|flex-1|inline-flex|order-|justify-self)/.test(c));
    const hide = keep.some((c) => c === "hidden");
    b.className = [ctx.btn, ctx.variant[b.getAttribute("data-button")] || ctx.variant.primary, ctx.size[b.getAttribute("data-size")] || ctx.size.md, ...keep].join(" ").split(/\s+/).filter((c) => !(hide && c === "inline-flex")).join(" ");
    b.setAttribute("data-slot", "button");
  }
  for (const i of d.querySelectorAll("img")) {
    const id = i.getAttribute("data-picture");
    if (i.hasAttribute("data-logo")) {
      if (!ctx.logo) { const s = d.createElement("span"); s.className = "text-xl font-semibold"; s.textContent = ctx.name; i.replaceWith(s); continue; }
      i.setAttribute("src", ctx.logo); i.setAttribute("alt", `${ctx.name} logo`); i.className = "h-7 w-auto";
    } else if (ctx.files[id]) {
      // Whole pictures only: cropping a screenshot cuts words in half.
      i.className = i.className.split(/\s+/).filter((c) => !/(^|:)(object-(cover|fill|left|right|top|bottom)|aspect-|-?scale-|-?translate|-?rotate|-?m[trblxy]?-\[?|absolute|inset|max-h-|min-h-|min-w-)/.test(c) && !(id.startsWith("image") && /(^|:)(h-|size-)/.test(c))).join(" ");
      if (id.startsWith("image")) { i.classList.add("h-auto", "max-w-full"); i.style.maxWidth = `min(100%, ${ctx.files[id].width}px)`; }
      i.setAttribute("src", ctx.files[id].file); i.setAttribute("width", ctx.files[id].width); i.setAttribute("height", ctx.files[id].height);
      if (!ctx.eager) i.setAttribute("loading", "lazy");
    } else i.remove();
  }
  for (const a of d.querySelectorAll("a[href]")) {
    const h = a.getAttribute("href");
    if (h.startsWith("#")) { if (h === "#" || !ctx.ids.includes(h.slice(1))) a.setAttribute("href", a.hasAttribute("data-button") ? ctx.cta : "#top"); continue; }
    let host = ""; try { host = new URL(h, ctx.origin).hostname.replace(/^www\./, ""); } catch { /* bad link */ }
    if (host !== ctx.domain && !host.endsWith(`.${ctx.domain}`)) a.setAttribute("href", ctx.cta);
    else a.setAttribute("href", new URL(h, ctx.origin).href);
  }
  d.querySelectorAll(".font-mono").forEach((e) => e.classList.remove("font-mono"));
  const walk = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) walk.currentNode.nodeValue = walk.currentNode.nodeValue.replace(/\s*—\s*/g, ", ");
  return { html: d.body.innerHTML.trim(), icons: [...wants] };
}, { html, ctx }).then(({ html, icons }) => {
  for (const n of icons) {
    const svg = icon(n);
    html = html.replace(new RegExp(`<i([^>]*)data-icon="${n.replace(/[^\w-]/g, "\\$&")}"([^>]*)></i>`, "g"), (_, a, b) => {
      const cls = `${a} ${b}`.match(/class="([^"]*)"/)?.[1] || "size-5";
      return svg.replace(/class="[^"]*"/, `class="${cls}" data-icon="${n}" aria-hidden="true"`);
    });
  }
  return html;
});

/** Why a rewritten section is worse than the one it replaces, or null. */
export const worse = (page, before, after) => page.evaluate(({ before, after }) => {
  const read = (h) => { const d = new DOMParser().parseFromString(h, "text/html"); return { pics: [...d.querySelectorAll("img[data-picture]")].map((i) => i.dataset.picture), todos: [...d.querySelectorAll("mark[data-todo]")].map((m) => m.textContent), text: d.body.textContent.trim().length }; };
  const a = read(before), b = read(after);
  const lost = [...new Set(a.pics)].filter((p) => !b.pics.includes(p));
  if (lost.length) return `it lost ${lost.join(", ")}`;
  if (b.todos.some((t) => t.length > 90 || /picture|screenshot|image|crop/i.test(t)) && !a.todos.length) return "it left a layout note on the page";
  return b.text < 5 ? "it came back empty" : null;
}, { before, after });

/** Links to a section that is gone: menu entries go too, buttons keep the main action. */
export const dropLinks = (page, html, ids, cta) => page.evaluate(({ html, ids, cta }) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  for (const a of d.querySelectorAll('a[href^="#"]')) {
    if (ids.includes(a.getAttribute("href").slice(1))) continue;
    if (a.hasAttribute("data-button") && !/ghost/.test(a.getAttribute("data-button"))) { a.setAttribute("href", cta); continue; }
    const li = a.closest("li");
    (li && li.querySelectorAll("a").length === 1 ? li : a).remove();
  }
  return d.body.innerHTML;
}, { html, ids, cta });

/** A finished section back to the short form, so it can be changed again. */
export const reopen = (page, html) => page.evaluate((html) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  for (const s of d.querySelectorAll("svg[data-icon]")) { const i = d.createElement("i"); i.setAttribute("data-icon", s.getAttribute("data-icon")); i.className = s.getAttribute("class") || ""; s.replaceWith(i); }
  for (const b of d.querySelectorAll("[data-button]")) { b.className = b.className.split(/\s+/).filter((c) => /^((sm|md|lg|max-md|max-sm):)?(w-|mt-|mb-|ml-|mr-|self-|hidden|flex-1|order-|justify-self)/.test(c)).join(" "); b.removeAttribute("data-slot"); }
  for (const i of d.querySelectorAll("img")) ["src", "width", "height", "loading"].forEach((a) => i.removeAttribute(a));
  return d.body.innerHTML;
}, html);

export const finishCtx = (run, section) => {
  const files = Object.fromEntries([...run.pictures, ...run.marks].filter((p) => section.pictures?.includes(p.id)).map((p) => [p.id, { file: p.file, width: p.width, height: p.height }]));
  const dark = section.tone === "dark" || section.tone === "brand";
  const logo = run.logos.find((l) => l.needs === (dark ? "dark" : "light")) || run.logos[0];
  return { btn: BTN, variant: VARIANT, size: SIZE, files, name: run.company.name, logo: logo?.file, ids: [...run.plan.sections.map((s) => s.id), "top"], cta: run.cta.href, origin: run.origin, domain: run.company.domain, eager: section.id === run.plan.sections[0].id || section.id === run.plan.sections[1].id };
};

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export async function assemble(dir, run) {
  const body = run.plan.sections.map((s) => {
    const tag = blocks.get(s.block)?.category === "header" ? "header" : blocks.get(s.block)?.category === "footer" ? "footer" : "section";
    return `<${tag} id="${esc(s.id)}" data-section="${tag === "header" ? "header" : esc(s.id)}" class="tone-${s.tone}${tag === "header" ? " sticky top-0 z-50" : ""}">\n${run.html[s.id] || ""}\n</${tag}>`;
  }).join("\n\n");
  fs.writeFileSync(path.join(dir, "index.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(run.plan.title)}</title>
<meta name="description" content="${esc(run.plan.description)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${esc(fontLink(run.tokens))}">
<link rel="stylesheet" href="styles.css">
</head>
<body id="top">
${body}
</body>
</html>
`);
  await compile(dir, run.tokens);
}
