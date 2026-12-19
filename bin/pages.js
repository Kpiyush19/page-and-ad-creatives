#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { RUNS } from "../src/env.js";

const HELP = `One prompt in, a landing page and its ads out.

  npm run pages -- "a landing page for avoma.com for teams leaving Gong"
      --competitors "Gong, Fathom"   whose ads to read (picked for you if left out)
      --ideas                        stop after suggesting pages
      --domain avoma.com             the website, if the name is shared
      --open                         open the page when it is done

  npm run pages -- --idea 2                         build suggestion 2 from the last --ideas
  npm run pages -- edit "make the hero shorter"     change the last run
  npm run pages -- undo                             take back the last change
  npm run pages -- approve                          freeze a copy to hand over
  npm run pages -- list
      --run <name>                   work on an older run

A prompt with a page address in it rebuilds that page.`;

const args = process.argv.slice(2);
const opts = {};
const rest = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (["--ideas", "--open", "--help", "-h"].includes(a)) opts[a.replace(/^-+/, "")] = true;
  else if (["--competitors", "--idea", "--domain", "--run"].includes(a)) { opts[a.slice(2)] = args[++i]; if (args[i] === undefined) fail(`${a} needs a value.`); }
  else if (a.startsWith("--")) fail(`Unknown option ${a}. Run with --help to see them all.`);
  else rest.push(a);
}
function fail(m) { console.error(m); process.exit(1); }

const runs = () => (fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter((d) => fs.existsSync(path.join(RUNS, d, "data/run.json"))).sort((a, b) => fs.statSync(path.join(RUNS, b, "data/run.json")).mtimeMs - fs.statSync(path.join(RUNS, a, "data/run.json")).mtimeMs) : []);
const pick = (ideas) => {
  const name = opts.run ? runs().find((r) => r === path.basename(opts.run)) : runs()[0];
  if (!name) fail(opts.run ? `No run called ${opts.run}.` : "No runs yet.");
  const dir = path.join(RUNS, name);
  if (!ideas && !fs.existsSync(path.join(dir, "index.html"))) fail(`${name} only has suggestions, no page yet.`);
  return dir;
};
const done = (dir) => {
  const r = path.relative(process.cwd(), dir) || ".";
  console.log(`\nPage       ${r}/index.html\nCreatives  ${r}/creatives/\nAd copy    ${r}/ads.md\nReport     ${r}/report.md`);
  if (opts.open) spawn(process.platform === "darwin" ? "open" : "xdg-open", [path.join(dir, "index.html")], { detached: true, stdio: "ignore" }).unref();
};

try {
  const [cmd, ...more] = rest;
  if (opts.idea) {
    if (cmd) fail("--idea builds from the last suggestions, so leave the prompt out.");
    const { build } = await import("../src/build.js");
    done(await build("", { from: pick(true), idea: Number(opts.idea) }));
  } else if (opts.help || opts.h || !cmd) console.log(HELP);
  else if (cmd === "list" && !more.length) console.log(runs().join("\n") || "No runs yet.");
  else if (cmd === "undo" && !more.length) { const dir = pick(); (await import("../src/edit.js")).undo(dir); console.log("Took back the last change."); done(dir); }
  else if (cmd === "approve" && !more.length) {
    const { to, run } = (await import("../src/edit.js")).approve(pick());
    const open = [...run.todos, ...run.openClaims];
    console.log(`Approved copy in ${path.relative(process.cwd(), to)}. Later edits do not change it until you approve again.`);
    if (open.length) console.log(`Still open in this copy:\n${open.map((o) => `- ${o}`).join("\n")}`);
  } else if (cmd === "edit") {
    if (!more.length) fail('Say what to change, like: edit "make the hero shorter"');
    const dir = pick();
    if (await (await import("../src/edit.js")).edit(dir, more.join(" "))) done(dir);
  } else {
    const { build } = await import("../src/build.js");
    const dir = await build(rest.join(" "), { ...opts, competitors: opts.competitors?.split(",").map((s) => s.trim()).filter(Boolean) });
    if (!opts.ideas) done(dir);
  }
} catch (e) {
  fail(`\nStopped: ${e.message}`);
}
