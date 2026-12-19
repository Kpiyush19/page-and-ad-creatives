import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { sameCompany, worthReading } from "../src/ads.js";
import { copyOf, replaceIn, unknownNumbers, whole } from "../src/facts.js";
import { contrast, onColor, readable } from "../src/color.js";
import { flourishes, fontLink, surfaces, inputCss } from "../src/theme.js";
import { fontName, pickPages } from "../src/site.js";
import { tidy } from "../src/creatives.js";
import { readHtml, readJson } from "../src/claude.js";
import { countTags } from "../src/strategy.js";
import { zip } from "../src/zip.js";

test("ads from a company with a similar name are left out", () => {
  const toast = { name: "Toast", domain: "toasttab.com" };
  assert.ok(sameCompany("Toast, Inc.", toast));
  assert.ok(sameCompany("Toast", toast));
  assert.ok(!sameCompany("Toastmasters International", toast));
  assert.ok(!sameCompany("Toast Masters", toast));
  assert.ok(!sameCompany("", toast));
  assert.ok(sameCompany("Fireflies.ai", { name: "Fireflies", domain: "fireflies.ai" }));
});

test("ads with words are read before ads with only a picture", () => {
  const list = worthReading([{ image: "a" }, { body: "words" }, {}, { body: "both", image: "b" }], 5);
  assert.deepEqual(list.map((a) => a.body || a.image), ["both", "words", "a"]);
});

test("a number with no source is caught", () => {
  const src = "Used by 1,200 teams. From $19 a month. Rated 4.6.";
  assert.deepEqual(unknownNumbers("1200 teams, $19, 4.6 stars", src), []);
  assert.deepEqual(unknownNumbers("Save 40% with 1,200 teams", src), ["40"]);
});

test("a quote must be whole and word for word, whatever its spacing", () => {
  const src = "What amazed us was the execution: Docket went live in under three weeks, and the agent was good.\nIn just two weeks, Docket’s AI agent generated 23 meetings,over five times our baseline conversion rate. What surprised us most?";
  assert.ok(whole("In just two weeks, Docket's AI agent generated 23 meetings, over five times our baseline conversion rate.", src));
  assert.ok(whole("“Docket went live in under three weeks”", src));
  assert.ok(!whole("AI agent generated 23 meetings, over five times our baseline conversion rate.", src)); // starts mid-sentence
  assert.ok(!whole("Docket went live in under three", src)); // stops mid-sentence
  assert.ok(!whole("Docket's AI agent generated 25 meetings", src));
});

test("a correction changes words but not ids or pictures", () => {
  const c = replaceIn({ id: "best", picture: "best", headline: "The best notes", points: ["best in class"] }, "best", "right");
  assert.equal(c.id, "best");
  assert.equal(c.picture, "best");
  assert.equal(c.headline, "The right notes");
  assert.deepEqual(c.points, ["right in class"]);
  assert.match(copyOf(c), /right in class/);
});

const look = { background: "#ffffff", ink: "#0c0a08", muted: "#61605e", soft: "#f6f6f2", border: "#e5e7eb", deep: "#1a1919", primary: "#e4f222", onPrimary: "#0c0a08", accent: "#e4f222", buttonRadius: 6, cardRadius: 16, buttonWeight: "600", headingWeight: "500", headingSpacing: 0, headingFont: { family: "Inter", query: "family=Inter" }, bodyFont: { family: "Inter", query: "family=Inter" } };

test("text can be read on every tone, even with a yellow brand", () => {
  for (const [tone, s] of Object.entries(surfaces(look))) {
    for (const [fg, bg] of [["foreground", "background"], ["muted-foreground", "background"], ["primary-text", "background"], ["card-foreground", "card"], ["primary-foreground", "primary"]]) {
      assert.ok(contrast(s[fg], s[bg]) >= 4.4, `${tone}: ${fg} on ${bg} is ${contrast(s[fg], s[bg]).toFixed(2)}`);
    }
  }
  assert.ok(contrast(readable("#ffff00", "#ffffff"), "#ffffff") >= 4.5);
  assert.equal(onColor("#e34626", "#ffffff"), "#ffffff");
});

test("a yellow brand is not turned olive for text", () => {
  assert.equal(surfaces(look).light["primary-text"], look.ink);
  assert.equal(surfaces(look).dark["primary-text"], look.primary);
});

test("the stylesheet source carries the brand", () => {
  const css = inputCss(look);
  assert.match(css, /--primary: #e4f222/);
  assert.match(css, /--button-radius: 6px/);
});

test("a gradient button and an accent phrase are carried by the theme", () => {
  const dark = { ...look, background: "#0f0f0f", ink: "#ffffff", muted: "#c9c9d3", soft: "#181818", border: "#2c2c2c", deep: "#181818", primary: "#3e4cba", onPrimary: "#ffffff", gradient: "linear-gradient(90deg, #3e4cba, #f1527c)", gradientStops: ["#3e4cba", "#f1527c"],
    headingAccent: { font: { family: "Playfair Display", query: "family=Playfair+Display:ital@1" }, italic: true, weight: "600", gradient: "linear-gradient(135deg, #c4cbef, #ffa0a0)", stops: ["#c4cbef", "#ffa0a0"] } };
  const f = flourishes(dark);
  assert.match(f.light["button-image"], /#3e4cba, #f1527c/);
  assert.equal(f.brand["button-image"], "none"); // the brand tone turns the button over
  assert.equal(f.light["accent-color"], "transparent");
  assert.equal(surfaces(dark).light.primary, "#3e4cba"); // not lightened under its own gradient
  const css = inputCss(dark);
  assert.match(css, /\[data-accent\] \{ font-family: "Playfair Display", Georgia, serif; font-style: italic/);
  assert.match(css, /--button-image: linear-gradient/);
  assert.match(fontLink(dark), /Playfair\+Display/);
  // A pale accent gradient cannot be read on a white page, so it falls back to a colour.
  const pale = flourishes({ ...look, headingAccent: dark.headingAccent });
  assert.equal(pale.light["accent-image"], "none");
  assert.notEqual(pale.light["accent-color"], "transparent");
  // Brands with neither keep plain buttons and plain headings.
  assert.equal(flourishes(look).light["button-image"], "none");
  assert.equal(flourishes(look).light["accent-color"], "inherit");
});

test("font names are read the way Google Fonts spells them", () => {
  assert.equal(fontName('"Plus Jakarta Sans font", sans-serif'), "Plus Jakarta Sans");
  assert.equal(fontName("__Inter_a1b2c3, system-ui"), "Inter");
  assert.equal(fontName("Fontin Sans, serif"), "Fontin Sans");
});

test("the pages read are the ones a landing page can be written from", () => {
  const at = (p) => `https://www.acme.io${p}`;
  const urls = ["/videos/product-demo/one", "/videos/product-demo/two", "/videos/product-demo/three", "/blog/a-post", "/request-for-demo", "/rethink-podcast/episode-1", "/chatgpt-prompts-for-marketing",
    "/case-study/a", "/case-study/b", "/case-study/c", "/case-study/d", "/case-study/e", "/report/voice-vs-text", "/reports", "/pricing", "/integrations", "/integrations/slack", "/platform/security-and-trust", "/platform", "/about-us"].map(at);
  const got = pickPages(urls, "Rebuild the Acme demo page with proof from case studies and reports, what it connects to, and security. Show the real product.", "acme.io", { company: "Acme" }).map((u) => new URL(u).pathname);
  assert.ok(!got.some((p) => /videos|blog|request|podcast|prompts/.test(p)), got.join(" "));
  const first = got.slice(0, 10);
  for (const p of ["/report/voice-vs-text", "/reports", "/pricing", "/integrations", "/platform/security-and-trust"]) assert.ok(first.includes(p), `${p} is not in ${first.join(" ")}`);
  assert.equal(first.filter((p) => p.startsWith("/case-study/")).length, 3); // three of a kind, then the rest wait
  assert.ok(got.indexOf("/integrations") < got.indexOf("/integrations/slack"));
});

test("creatives the layouts cannot draw are put right", () => {
  const out = tidy([{ id: "A b", layout: "product", picture: "nope", headline: "x" }, { id: "a-b", layout: "list", tone: "pink", points: ["1"], headline: "y", stat: "9" }, { layout: "proof" }], []);
  assert.equal(out.length, 2);
  assert.equal(out[0].layout, "statement");
  assert.notEqual(out[0].id, out[1].id);
  assert.equal(out[1].tone, "light");
  assert.equal(out[1].stat, undefined);
});

test("answers are read with or without a code fence", () => {
  assert.deepEqual(readJson('Here:\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
  assert.deepEqual(readJson('{"a":[1,2]}'), { a: [1, 2] });
  assert.equal(readHtml("```html\n<p>x</p>\n```"), "<p>x</p>");
  assert.throws(() => readHtml("sorry"));
});

test("counts only include labelled ads", () => {
  const c = countTags([{ tags: { proof: "none" } }, { tags: { proof: "number" } }, { tags: { proof: "none" } }, {}]);
  assert.equal(c.total, 3);
  assert.deepEqual(c.proof, { none: 2, number: 1 });
});

test("the carousel zip opens", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zip-"));
  const f = path.join(dir, "a.zip");
  fs.writeFileSync(f, zip([{ name: "one.txt", data: Buffer.from("hello") }, { name: "two.txt", data: Buffer.from("there") }]));
  assert.match(execFileSync("unzip", ["-t", f]).toString(), /No errors detected/);
  fs.rmSync(dir, { recursive: true });
});

test("SerpApi answers are read, cached, and never carry the key", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { ROOT } = await import("../src/env.js");
  const cache = path.join(ROOT, ".cache/serpapi");
  const before = new Set(fs.existsSync(cache) ? fs.readdirSync(cache) : []);
  t.after(() => { for (const f of fs.existsSync(cache) ? fs.readdirSync(cache) : []) if (!before.has(f)) fs.rmSync(path.join(cache, f)); });
  const code = `
    let calls = 0;
    globalThis.fetch = async (u) => { calls++; const e = new URL(u).searchParams.get("engine");
      const body = { linkedin_ad_library: { ads: [{ advertiser: { name: "Zzqco Inc." }, headline: "Hi", snippet: "Words", image: "https://x/y.png", details_link: "https://l/1" }, { advertiser: { name: "Zzqcomasters" }, headline: "No" }] },
        meta_ad_library: { ads: [{ page_name: "Zzqco", body: { text: "Meta words" }, cards: [{ title: "Card", resized_image: "https://x/c.png", link: "https://zzqco.com/lp" }], details_link: "https://m/1", start_date: 1760000000 }, { page_name: "Fan page", body: "zzqco is great", link: "https://other.com" }] },
        google_ads_transparency_center: { error: "Monthly limit for TESTKEY reached" } }[e];
      return { ok: true, status: 200, json: async () => body }; };
    const { adsFor, searches } = await import("./src/ads.js");
    const co = { name: "Zzqco", domain: "zzqco.com" };
    const a = await adsFor(co, {}); const n = calls; await adsFor(co, {});
    console.log(JSON.stringify({ a, n, calls, searches }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, env: { ...process.env, SERPAPI_KEY: "TESTKEY" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.stdout.includes("TESTKEY"));
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.a.ads.map((x) => `${x.platform}:${x.headline}`), ["LinkedIn:Hi", "Meta:Card"]);
  assert.equal(out.a.ads[1].image, "https://x/c.png");
  assert.equal(out.a.ads[1].body, "Meta words");
  assert.match(out.a.notes[0], /Google could not be read.*\[key\]/);
  assert.equal(out.n, 3);
  assert.equal(out.calls, 4); // only the failed one is asked again
  assert.equal(out.searches.cached, 2);
});
