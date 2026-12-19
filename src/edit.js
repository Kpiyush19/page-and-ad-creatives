/* Changes to a finished run, asked for in plain words. Every change is kept as
   a step back, and the approved copy only moves when you approve again. */
import fs from "node:fs";
import path from "node:path";
import { launch } from "./browser.js";
import { askJson, data, usage } from "./claude.js";
import { blocks, catalog, dropLinks, finish, finishCtx, reopen, writeSection } from "./page.js";
import { CREATIVE_SPEC, PLAIN, TONES } from "./strategy.js";
import { checkFacts, finishRun, load, say } from "./build.js";
import { render, tidy } from "./creatives.js";
import { onColor } from "./color.js";
import { zip } from "./zip.js";

const steps = (dir) => { const h = path.join(dir, "data/history"); return fs.existsSync(h) ? fs.readdirSync(h).map(Number).filter(Boolean).sort((a, b) => a - b) : []; };
const KEEP = ["index.html", "styles.css", "report.md", "ads.md", "creatives", "screenshots", "data/run.json"];

function keep(dir) {
  const n = (steps(dir).at(-1) || 0) + 1;
  const to = path.join(dir, "data/history", String(n));
  for (const f of KEEP) if (fs.existsSync(path.join(dir, f))) fs.cpSync(path.join(dir, f), path.join(to, f), { recursive: true });
}

export function undo(dir) {
  const n = steps(dir).at(-1);
  if (!n) throw new Error("Nothing to undo.");
  const from = path.join(dir, "data/history", String(n));
  for (const f of KEEP) {
    if (!fs.existsSync(path.join(from, f))) continue;
    fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    fs.cpSync(path.join(from, f), path.join(dir, f), { recursive: true });
  }
  fs.rmSync(from, { recursive: true });
}

export function approve(dir) {
  const to = path.join(dir, "approved");
  fs.rmSync(to, { recursive: true, force: true });
  for (const f of ["index.html", "styles.css", "assets", "creatives", "ads.md"]) fs.cpSync(path.join(dir, f), path.join(to, f), { recursive: true });
  return { to, run: load(dir) };
}

const route = (run, request) => askJson({
  system: `You turn a marketer's request into changes to a landing page and its ads.
Answer with only a JSON array of changes, as few as the request needs:
{"do": "section", "id": "<section id>", "change": "<exactly what to change>", "heading": "<new heading, only if it changes>", "pictures": ["<only if the pictures change>"]}
{"do": "add", "after": "<section id>", "id": "<new id>", "block": "<name from the library>", "tone": "light|soft|dark|brand", "heading": "...", "job": "...", "facts": [], "pictures": []}
{"do": "remove", "id": "<section id>"}
{"do": "move", "id": "<section id>", "after": "<section id>"}
{"do": "tone", "id": "<section id>", "tone": "light|soft|dark|brand"}
{"do": "brand", "set": {"primary": "#rrggbb", "background": "#rrggbb", "ink": "#rrggbb", "soft": "#rrggbb", "deep": "#rrggbb", "accent": "#rrggbb", "buttonRadius": <px, 999 for pill>, "cardRadius": <px>}} with only the values that change. This restyles the page and every ad.
{"do": "creative", "id": "<creative id>", "set": {<only the fields that change>}}. To change its format, set a new layout with the fields that layout needs, made from the same words.
{"do": "creative-add", "creative": {...}}
{"do": "creative-remove", "id": "<creative id>"}
{"do": "cannot", "why": "<if the request needs something these changes cannot do, or a fact that is not known>"}
${CREATIVE_SPEC}
Facts only from the brief. ${PLAIN}`,
  parts: [run.brief, data("sections", run.plan.sections.map(({ id, block, tone, heading, job, pictures }) => ({ id, block, tone, heading, job, pictures }))), data("creatives", run.creatives.map(({ files, evidence, why, ...c }) => c)),
    data("brand", Object.fromEntries(["primary", "background", "ink", "soft", "deep", "accent", "buttonRadius", "cardRadius"].map((k) => [k, run.tokens[k]]))),
    data("pictures", [...run.pictures, ...run.marks].map((p) => `${p.id} ${p.kind || p.role}: ${p.shows || p.company}`).join("\n")), data("library", catalog), `Request: ${request}`],
  check: (j) => { if (!Array.isArray(j)) throw new Error("no changes"); },
});

export async function edit(dir, request) {
  const run = load(dir);
  const todo = await route(run, request);
  const no = todo.filter((t) => t.do === "cannot");
  no.forEach((t) => say("cannot", t.why));
  if (no.length === todo.length) return false;
  keep(dir);
  const browser = await launch();
  try {
    const work = await (await browser.newContext()).newPage();
    const list = run.plan.sections;
    const at = (id) => list.findIndex((s) => s.id === id);
    const touched = new Set(), ads = new Set(), jobs = [];
    let restyle = false;
    const write = (s, extra) => jobs.push((async () => {
      const raw = await writeSection({ links: run.links, brief: run.brief, plan: run.plan, section: s, pictures: run.pictures, marks: run.marks, page: work, accent: !!run.tokens.headingAccent, ...extra });
      run.html[s.id] = await finish(work, raw, finishCtx(run, s));
      touched.add(s.id);
      say("section", s.id);
    })());
    for (const t of todo) {
      const i = at(t.id);
      if (t.do === "section" && i >= 0) {
        if (t.heading) list[i].heading = t.heading;
        if (t.pictures) list[i].pictures = t.pictures;
        write(list[i], { current: await reopen(work, run.html[t.id]), note: `${t.change}${t.heading ? `\nThe heading is now: ${t.heading}` : ""}` });
      } else if (t.do === "add" && blocks.has(t.block) && i < 0) {
        const s = { id: t.id, block: t.block, tone: TONES.includes(t.tone) ? t.tone : "light", heading: t.heading || "", job: t.job || "", facts: t.facts || [], pictures: t.pictures || [] };
        const after = at(t.after);
        list.splice(after < 0 ? list.length - 1 : after + 1, 0, s);
        write(s, {});
      } else if (t.do === "remove" && i >= 0) { list.splice(i, 1); delete run.html[t.id]; say("removed", t.id); }
      else if (t.do === "move" && i >= 0 && at(t.after) >= 0) { const [s] = list.splice(i, 1); list.splice(at(t.after) + 1, 0, s); say("moved", t.id); }
      else if (t.do === "tone" && i >= 0 && TONES.includes(t.tone)) { list[i].tone = t.tone; say("tone", `${t.id} is ${t.tone}`); }
      else if (t.do === "brand") {
        for (const [k, v] of Object.entries(t.set || {})) {
          if (/Radius$/.test(k) ? Number.isFinite(v) : /^#[0-9a-f]{6}$/i.test(v)) run.tokens[k] = v;
        }
        // A new main colour replaces the gradient that was read from the site.
        if (t.set?.primary) { run.tokens.onPrimary = onColor(run.tokens.primary); run.tokens.gradient = null; run.tokens.gradientStops = null; }
        restyle = true;
        say("brand", JSON.stringify(t.set));
      } else if (t.do === "creative" && run.creatives.some((c) => c.id === t.id)) { run.creatives = run.creatives.map((c) => (c.id === t.id ? { ...c, ...t.set, id: c.id } : c)); ads.add(t.id); }
      else if (t.do === "creative-add" && t.creative) { run.creatives.push(t.creative); }
      else if (t.do === "creative-remove") { const c = run.creatives.find((x) => x.id === t.id); c?.files?.forEach((f) => fs.rmSync(path.join(dir, f.file), { force: true })); fs.rmSync(path.join(dir, "creatives", `${t.id}.zip`), { force: true }); run.creatives = run.creatives.filter((x) => x.id !== t.id); }
    }
    await Promise.all(jobs);
    if (todo.some((t) => t.do === "remove")) for (const s of list) run.html[s.id] = await dropLinks(work, run.html[s.id], [...list.map((x) => x.id), "top"], run.cta.href);
    const before = new Set(run.creatives.filter((c) => c.files).map((c) => c.id));
    run.creatives = tidy(run.creatives, run.pictures);
    run.creatives.forEach((c) => { if (!before.has(c.id)) ads.add(c.id); });
    run.openClaims = run.openClaims.filter((o) => ![...touched].some((id) => o.includes(`section ${id}`) || o.includes(`section:${id}`)) && ![...ads].some((id) => o.includes(`creative ${id}`) || o.includes(`creative:${id}`)));
    await checkFacts(run, work, [...touched], [...ads]);
    if (restyle || ads.size) { run.creativeNotes = await render(dir, run, browser, { zip, only: restyle ? null : [...ads] }); say("creatives", restyle ? "all redrawn" : [...ads].join(", ")); }
    (run.edits ||= []).push({ request, at: new Date().toISOString() });
    run.usage.calls += usage.calls; run.usage.cost += usage.cost;
    await finishRun(dir, run, browser, work);
    return true;
  } catch (e) {
    undo(dir);
    throw new Error(`Nothing was changed. ${e.message}`);
  } finally {
    await browser.close();
  }
}
