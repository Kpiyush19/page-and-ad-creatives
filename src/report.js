/* report.md and ads.md: what was built, why, and what to check. */
import fs from "node:fs";
import path from "node:path";
import { MODEL } from "./env.js";

const pct = (n, t) => (t ? `${Math.round((n / t) * 100)}%` : "0%");
const line = (a) => `[${a.id}](${a.link}) ${a.company}, ${a.platform}: ${(a.headline || a.says || a.body || "picture ad").slice(0, 110)}`;

export function writeReport(dir, run) {
  const all = new Map([...run.ownAds, ...run.theirAds].map((a) => [a.id, a]));
  const ads = (ids) => (ids || []).map((i) => all.get(i)).filter(Boolean).map((a) => `- ${line(a)}`).join("\n");
  const count = (o, t) => Object.entries(o || {}).slice(0, 4).map(([k, n]) => `${k} ${pct(n, t)}`).join(", ");
  const { picked, ideas, counts } = run;
  const f = run.tokens.headingFont, g = run.tokens.bodyFont;
  const subs = [...new Map([f, g, run.tokens.headingAccent?.font].filter(Boolean).filter((x) => !x.exact && !/^(system-ui|-apple-system|blinkmac|ui-sans|sans-serif|serif|arial|helvetica$|the system font)/i.test(x.theirs)).map((x) => [x.theirs, x])).values()];
  const out = [
    `# ${run.company.name}: ${picked.title}`,
    `Request: ${run.request}`,
    `**Angle.** ${picked.angle}`,
    `**For.** ${picked.audience}`,
    picked.why,
    `## Check before it goes out`,
    [
      ...run.todos.map((t) => `- Missing: ${t}`),
      ...run.openClaims.map((t) => `- Not found in the sources: ${t}`),
      ...run.qa.map((q) => `- ${q.at}, ${q.section}: ${q.problem}`),
      ...run.creativeNotes.map((n) => `- ${n}`),
      ...subs.map((s) => `- ${s.theirs} is not on Google Fonts, so the page uses ${s.family}. Swap it in if you hold the licence.`),
      ...(run.logos.length ? [] : ["- No logo file was found on the site."]),
      ...run.notes.map((n) => `- ${n}`),
    ].join("\n") || "Nothing open.",
    `## What the ads say`,
    ideas.summary,
    ads(picked.answers) && `Ads this page answers:\n\n${ads(picked.answers)}`,
    run.theirAds.length ? ideas.competitors : "No competitor ads were found.",
    ads(picked.against) && `Competitor ads it argues against:\n\n${ads(picked.against)}`,
    counts.total && [`| Competitor ads (${counts.total} read) | |`, `|---|---|`, ...["visual", "message", "proof", "offer", "format"].map((k) => `| ${k[0].toUpperCase()}${k.slice(1)} | ${count(counts[k], counts.total)} |`)].join("\n"),
    `## Other pages worth building`,
    ideas.pages.filter((p) => p !== picked).map((p) => `- **${p.title}.** ${p.angle} ${p.why}`).join("\n") || "None.",
    `## Sections`,
    run.plan.sections.map((s) => `- \`${s.id}\` from ${s.block}, ${s.tone}${s.heading ? `: ${s.heading}` : ""}`).join("\n"),
    `## Creatives`,
    run.creatives.map((c) => `### ${c.id}\n\n${c.layout}. ${c.why || ""}\n\n${ads(c.evidence)}\n\n${c.files.map((x) => `![](${x.file})`).join(" ")}`).join("\n\n"),
    `## Where the facts came from`,
    run.facts.filter((x) => run.usedFacts.includes(x.id)).map((x) => `- ${x.claim} ([page](${x.url}): "${x.quote}")`).join("\n") || "None used.",
    run.fixes.length && `Wording changed by the fact check:\n\n${run.fixes.map((x) => `- ${x.id}: "${x.find}" became "${x.replace}" (${x.reason})`).join("\n")}`,
    `## This run`,
    `Model: ${run.usage.models.join(", ") || MODEL}. ${run.usage.calls} calls, worth $${run.usage.cost.toFixed(2)} at list price. Ads from ${run.usage.source}${run.usage.searches ? `, ${run.usage.searches} searches used` : ""}. Took ${run.usage.minutes} minutes.`,
  ].filter(Boolean).join("\n\n");
  fs.writeFileSync(path.join(dir, "report.md"), `${out.replace(/\s*—\s*/g, ", ")}\n`);
  fs.writeFileSync(path.join(dir, "ads.md"), `${[
    `# Ad copy for ${run.company.name}`,
    ...run.creatives.map((c) => `## ${c.id}\n\n${c.post || ""}\n\n**${c.title || ""}**\n\n${c.files.map((x) => x.file).join(", ")}`),
    run.search && `## Google search\n\nHeadlines\n\n${run.search.headlines.map((h) => `- ${h} (${h.length})`).join("\n")}\n\nDescriptions\n\n${run.search.descriptions.map((h) => `- ${h} (${h.length})`).join("\n")}`,
  ].filter(Boolean).join("\n\n").replace(/\s*—\s*/g, ", ")}\n`);
}
