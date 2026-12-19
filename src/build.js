/* One prompt to a page and its ads. */
import fs from "node:fs";
import path from "node:path";
import { RUNS, SERPAPI_KEY } from "./env.js";
import { inspect, launch } from "./browser.js";
import { adsFor, rootOf, searches, worthReading } from "./ads.js";
import { readSite } from "./site.js";
import { usage } from "./claude.js";
import * as S from "./strategy.js";
import { assemble, blocks, catalog, finish, finishCtx, reopen, worse, writeSection } from "./page.js";
import { look, review } from "./qa.js";
import * as F from "./facts.js";
import { render, reviewCreatives, tidy } from "./creatives.js";
import { zip } from "./zip.js";
import { writeReport } from "./report.js";

const t0 = Date.now();
export const say = (step, text) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${step.padEnd(12)}${text}`);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48).replace(/-$/, "");

export function save(dir, run) {
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  const drop = (k, v) => (k === "thumb" || k === "png" || k === "shot" ? undefined : v);
  fs.writeFileSync(path.join(dir, "data/run.json"), JSON.stringify(run, drop, 1));
}
export const load = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "data/run.json"), "utf8"));

const number = (ads, p) => ads.forEach((a, i) => { a.id = `${p}${i + 1}`; });

/* ---------- Checks shared by a build and an edit ---------- */

export async function checkFacts(run, page, sectionIds, creativeIds) {
  const pieces = [];
  for (const id of sectionIds) if (run.html[id]) pieces.push({ id: `section:${id}`, text: await F.textOf(page, run.html[id]) });
  for (const c of run.creatives) if (creativeIds.includes(c.id)) pieces.push({ id: `creative:${c.id}`, text: F.copyOf(c) });
  if (creativeIds.length && run.search) pieces.push({ id: "search", text: [...run.search.headlines, ...run.search.descriptions].join("\n") });
  if (!pieces.length) return;
  const found = await F.checkClaims(run, pieces).catch((e) => { run.openClaims.push(`the fact check did not finish (${e.message})`); return []; });
  for (const x of found) {
    if (!x?.id || !x.find || x.replace == null) continue;
    const piece = pieces.find((p) => p.id === x.id) || pieces.find((p) => p.id.endsWith(`:${x.id}`)) || pieces.find((p) => p.text.includes(x.find));
    const [kind, id] = (piece?.id || x.id).split(":");
    let hit = false;
    if (kind === "section" && run.html[id]) { const h = await F.replaceText(page, run.html[id], x.find, x.replace); if (h) { run.html[id] = h; hit = true; } }
    if (kind === "creative") run.creatives = run.creatives.map((c) => { if (c.id !== id || !F.copyOf(c).includes(x.find)) return c; hit = true; return F.replaceIn(c, x.find, x.replace); });
    if (kind === "search") { const before = JSON.stringify(run.search); run.search = F.replaceIn(run.search, x.find, x.replace); hit = before !== JSON.stringify(run.search); }
    if (hit) run.fixes.push(x); else run.openClaims.push(`"${x.find}" in ${x.id} (${x.reason})`);
  }
  // The last word is a plain lookup, not a model: any number with no source.
  const src = F.sourcesOf(run);
  for (const id of sectionIds) {
    if (!run.html[id]) continue;
    for (const n of F.unknownNumbers(await F.textOf(page, run.html[id]), src)) run.openClaims.push(`the number ${n} in section ${id}`);
    for (const q of await F.wrongQuotes(page, run.html[id], src)) run.openClaims.push(`a quote that is not word for word in section ${id}: "${q.slice(0, 90)}"`);
  }
  for (const c of run.creatives) if (creativeIds.includes(c.id)) for (const n of F.unknownNumbers(F.copyOf(c), src)) run.openClaims.push(`the number ${n} in creative ${c.id}`);
  for (const c of run.creatives) if (creativeIds.includes(c.id)) for (const [, q] of F.copyOf(c).matchAll(/["“]([^"”\n]{20,})["”]/g)) if (!F.whole(q, src)) run.openClaims.push(`a quote that is not word for word in creative ${c.id}: "${q.slice(0, 90)}"`);
}

export async function finishRun(dir, run, browser, page) {
  run.todos = [];
  for (const s of run.plan.sections) {
    const t = await page.evaluate((h) => [...new DOMParser().parseFromString(h, "text/html").querySelectorAll("mark[data-todo]")].map((m) => m.textContent.trim()), run.html[s.id] || "");
    t.forEach((x) => run.todos.push(`${x} in section ${s.id}`));
  }
  run.openClaims = [...new Set(run.openClaims)];
  await assemble(dir, run);
  const seen = await look(dir, browser);
  run.qa = seen.list;
  save(dir, run);
  writeReport(dir, run);
  return seen;
}

const shrinkAll = async (run, page) => {
  const out = {};
  for (const c of run.creatives) { out[c.id] = []; for (const f of c.files) if (f.png) { const l = await inspect(page, f.png, 620); if (l) out[c.id].push(l.jpeg); } }
  return out;
};

/* ---------- The build ---------- */

export async function build(prompt, opts) {
  const browser = await launch();
  const work = await (await browser.newContext()).newPage();
  let made = null;
  try {
    if (opts.from) {
      // Carry on from saved suggestions, so "idea 2" is the one that was shown.
      const run = load(opts.from);
      const picked = run.ideas.pages[opts.idea - 1];
      if (!picked) throw new Error(`There are ${run.ideas.pages.length} suggestions, so pick 1 to ${run.ideas.pages.length}.`);
      run.picked = picked;
      say("idea", picked.title);
      return await produce(opts.from, run, browser, work);
    }
    const want = await S.readPrompt(prompt);
    const domain = rootOf(opts.domain || want.pageUrl || want.domain || "");
    if (!domain) throw new Error(`I could not tell which website ${want.name || "that company"} uses. Add it to the prompt, like "for avoma.com".`);
    const company = { name: want.name || domain.split(".")[0], domain };
    say("company", `${company.name} at ${domain}${want.sure === false ? ". Not certain this is the one you mean; put the website in the prompt if it is not" : ""}`);

    const dir = path.join(RUNS, `${slug(company.name)}-${new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}`);
    made = dir;
    fs.mkdirSync(path.join(dir, "data"), { recursive: true });
    if (!SERPAPI_KEY) say("ads", "No SERPAPI_KEY in .env, so LinkedIn and Google are read directly and Meta is skipped");

    const [site, own] = await Promise.all([
      readSite({ domain, pageUrl: want.pageUrl, request: want.request || prompt, dir, browser, log: (t) => say("site", t) }),
      adsFor(company, { browser, log: (t) => say("ads", t) }),
    ]);
    const notes = [...own.notes];

    // Competitors, facts and pictures do not depend on each other.
    const rivalAds = async () => {
      const names = opts.competitors?.length ? opts.competitors : want.competitors?.length ? want.competitors : null;
      let list = [];
      try {
        list = names ? await S.findDomains(company.name, names) : await S.nameCompetitors(company.name, site);
      } catch (e) { notes.push(`Competitors could not be named: ${e.message}`); }
      list = list.filter((c) => c?.name).slice(0, 4);
      for (const c of list) if (!c.domain) notes.push(`${c.name}: its website is not known, so Google ads were skipped`);
      say("competitors", list.map((c) => c.name).join(", ") || "none");
      const got = await Promise.all(list.map((c) => adsFor(c, { browser, log: (t) => say("ads", t) })));
      got.forEach((g) => notes.push(...g.notes));
      const theirs = got.flatMap((g) => worthReading(g.ads, 16));
      const ours = worthReading(own.ads, 24);
      number(ours, "A"); number(theirs, "C");
      await S.loadThumbs([...ours, ...theirs], browser);
      await S.tagAds([...ours, ...theirs]);
      say("ads", `Labelled ${[...ours, ...theirs].filter((a) => a.tags).length} ads`);
      return { list, ours, theirs };
    };
    const [rivals, { facts, dropped }, pics] = await Promise.all([
      rivalAds(),
      S.gatherFacts(company.name, site).then((r) => { say("facts", `${r.facts.length} facts with their source${r.dropped ? `, ${r.dropped} dropped because the quote was not on the page` : ""}`); return r; }),
      S.describePictures(company.name, site.pictures, site.customers).then((r) => { say("pictures", `${r.pictures.length} usable pictures, ${r.marks.filter((m) => m.role === "customer").length} customer logos`); return r; }),
    ]);
    if (facts.length < 3) throw new Error(`Only ${facts.length} facts could be confirmed on ${domain}, which is too little to write a page from.`);

    const counts = S.countTags(rivals.theirs);
    const ideas = await S.suggest({ company, request: want.request || prompt, rebuild: want.pageUrl, ownAds: rivals.ours, theirAds: rivals.theirs, counts, facts, sitePages: site.sitePages });
    const picked = ideas.pages[ideas.pick] || ideas.pages[0];
    say("ideas", ideas.pages.map((p, i) => `${i + 1}. ${p.title}${p === picked && !opts.ideas ? " (building this)" : ""}`).join("  "));

    const run = {
      prompt, request: want.request || prompt, company, origin: site.origin, at: new Date().toISOString(),
      tokens: site.tokens, logos: site.logos, pictures: pics.pictures, marks: pics.marks, cta: site.cta || { label: "Get in touch", href: `${site.origin}/` },
      pages: site.pages, facts, ownAds: rivals.ours, theirAds: rivals.theirs, competitors: rivals.list, counts, ideas, picked, notes,
      html: {}, creatives: [], fixes: [], openClaims: [], todos: [], qa: [], creativeNotes: [], usedFacts: [], dropped,
    };
    run.links = site.links;
    if (site.shot) fs.writeFileSync(path.join(dir, "data/home.jpg"), site.shot);
    if (opts.ideas) {
      save(dir, run);
      ideas.pages.forEach((p, i) => console.log(`\n${i + 1}. ${p.title}\n   ${p.angle}\n   ${p.why}${p.answers?.length ? `\n   Ads: ${p.answers.map((x) => run.ownAds.find((a) => a.id === x)?.link).filter(Boolean).slice(0, 3).join(" ")}` : ""}`));
      console.log("\nBuild one of these: npm run pages -- --idea 2");
      return dir;
    }
    return await produce(dir, run, browser, work);
  } catch (e) {
    // Nothing worth keeping if it stopped before the plan was saved.
    if (made && !fs.existsSync(path.join(made, "data/run.json"))) fs.rmSync(made, { recursive: true, force: true });
    throw e;
  } finally {
    await browser.close();
  }
}

/* From a chosen page idea to the finished page and ads. */
async function produce(dir, run, browser, work) {
  const { company, counts, notes, picked, facts } = run;
  const homeShot = path.join(dir, "data/home.jpg");
  run.brief = S.makeBrief({ company, request: run.request, page: picked, ownAds: run.ownAds, theirAds: run.theirAds, facts, cta: run.cta, logo: run.logos[0] });
  const finishUsage = () => { run.usage = { calls: usage.calls, cost: usage.cost, models: [...usage.models], searches: searches.used, source: SERPAPI_KEY ? "SerpApi" : "LinkedIn's and Google's public pages", minutes: Math.max(1, Math.round((Date.now() - t0) / 60000)) }; };
  /* Page and ads are made side by side. */
  const makePage = async () => {
    const plan = await S.planPage({ brief: run.brief, catalog, pictures: run.pictures, marks: run.marks, rebuild: run.pages.find((p) => p.rebuild)?.text });
    const ids = new Set();
    plan.sections = plan.sections.filter((s) => blocks.has(s.block)).map((s) => {
      let id = slug(s.id || s.block) || "section";
      while (ids.has(id) || id === "top") id += "-2";
      ids.add(id);
      const cat = blocks.get(s.block).category;
      let tone = S.TONES.includes(s.tone) ? s.tone : "light";
      if (cat === "header" || cat === "footer") { const need = run.logos[0]?.needs; if (need === "dark") tone = "dark"; else if (cat === "header" || !run.logos.some((l) => l.needs === "dark")) tone = tone === "soft" ? "soft" : "light"; }
      return { ...s, id, tone };
    });
    run.plan = plan;
    run.usedFacts.push(...plan.sections.flatMap((s) => s.facts || []));
    say("plan", plan.sections.map((s) => s.id).join(", "));
    await Promise.all(plan.sections.map(async (s) => {
      const raw = await writeSection({ links: run.links, brief: run.brief, plan, section: s, pictures: run.pictures, marks: run.marks, page: work, accent: !!run.tokens.headingAccent });
      run.html[s.id] = await finish(work, raw, finishCtx(run, s));
      say("section", `${s.id} from ${s.block}`);
    }));
    await assemble(dir, run);
    const first = await look(dir, browser);
    say("check", `${first.list.length} measured problems`);
    const seen = await review({ plan, pics: first.pics, home: fs.existsSync(homeShot) ? fs.readFileSync(homeShot) : null, brand: company.name }).catch((e) => { notes.push(`The visual review did not finish: ${e.message}`); return { fixes: [] }; });
    const fixes = new Map();
    const put = (id, t) => { if (run.html[id]) fixes.set(id, [...(fixes.get(id) || []), t]); };
    seen.fixes?.forEach((f) => put(f.section, f.fix));
    first.list.forEach((p) => put(p.section, `On ${p.at}: ${p.problem}`));
    const quotes = async () => { for (const s of plan.sections) for (const q of await F.wrongQuotes(work, run.html[s.id], F.sourcesOf(run))) put(s.id, `This quote is not word for word, or it starts or stops in the middle of a sentence: "${q}". Use whole sentences exactly as the facts give them, or drop it.`); };
    await quotes();
    const redo = async () => {
      if (!fixes.size) return;
      say("review", `Redoing ${[...fixes.keys()].join(", ")}`);
      await Promise.all([...fixes].map(async ([id, list]) => {
        const s = plan.sections.find((x) => x.id === id);
        try {
          const raw = await writeSection({ links: run.links, brief: run.brief, plan, section: s, pictures: run.pictures, marks: run.marks, page: work, accent: !!run.tokens.headingAccent, current: await reopen(work, run.html[id]), note: list.slice(0, 8).join("\n") });
          const html = await finish(work, raw, finishCtx(run, s));
          const bad = await worse(work, run.html[id], html);
          if (bad) say("review", `Kept ${id} as it was: ${bad}`); else run.html[id] = html;
        } catch (e) { notes.push(`Section ${id} kept its earlier version: ${e.message}`); }
      }));
    };
    await redo();
    // Measured again, since a redo can bring its own problems.
    fixes.clear();
    await assemble(dir, run);
    (await look(dir, browser, { shots: false })).list.forEach((p) => put(p.section, `On ${p.at}: ${p.problem}`));
    await quotes();
    await redo();
  };
  const makeAds = async () => {
    const p = await S.planCreatives({ brief: run.brief, counts, pictures: run.pictures, accent: !!run.tokens.headingAccent });
    run.creatives = tidy(p.creatives, run.pictures);
    run.search = { headlines: (p.search?.headlines || []).filter((h) => h.length <= 30), descriptions: (p.search?.descriptions || []).filter((h) => h.length <= 90) };
    run.usedFacts.push(...run.creatives.flatMap((c) => c.facts || []));
    const bad = await render(dir, run, browser, { zip });
    say("creatives", run.creatives.map((c) => c.id).join(", "));
    const r = await reviewCreatives(run, bad, await shrinkAll(run, work)).catch((e) => { notes.push(`The creative review did not finish: ${e.message}`); return { fixes: [] }; });
    if (r.fixes?.length) {
      const set = new Map(r.fixes.map((f) => [f.id, f.set]));
      run.creatives = tidy(run.creatives.map((c) => (set.has(c.id) ? { ...c, ...set.get(c.id), id: c.id } : c)), run.pictures);
      say("review", `Redrawing ${[...set.keys()].join(", ")}`);
    }
  };
  await Promise.all([makePage(), makeAds()]);

  await checkFacts(run, work, run.plan.sections.map((s) => s.id), run.creatives.map((c) => c.id));
  say("facts", `${run.fixes.length} wordings corrected, ${run.openClaims.length} left for you to check`);
  run.usedFacts = [...new Set(run.usedFacts)];
  run.creativeNotes = await render(dir, run, browser, { zip });
  finishUsage();
  await finishRun(dir, run, browser, work);
  return dir;
}
