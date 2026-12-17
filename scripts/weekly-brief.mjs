// Havn Monday progress brief for Joakim. Runs in GitHub Actions right after the SEO check, or by hand:
//   node scripts/weekly-brief.mjs
// Reads: out/seo-report.md (this week), health.json, data/pointer.json, the previous brief and the latest
// employer-leads branch (both optional). Needs no sign-in. Writes out/weekly-brief.md. Sends nothing.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execSync } from "node:child_process";

const OUT = process.env.BRIEF_OUT || "out/weekly-brief.md";
const SEO = process.env.SEO_REPORT || "out/seo-report.md";
const today = new Date().toISOString().slice(0, 10);
const rd = async (f) => { try { return await readFile(f, "utf8"); } catch { return ""; } };
const js = async (f) => { try { return JSON.parse(await rd(f)); } catch { return null; } };
const git = (c) => { try { return execSync(c, { stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch { return ""; } };

const seo = await rd(SEO);
const health = await js("health.json"), pointer = await js("data/pointer.json");
const verdict = (seo.match(/\*\*Verdict: ([^*]+)\*\*/) || [])[1] || "SEO report missing";
const missing = !seo;
const blocking = missing || /no blocking/.test(verdict) ? 0 : Number((verdict.match(/(\d+)/) || [])[1] || 1);
const improve = (seo.split("## Improve")[1] || "").split("## Weekly readings")[0];
const improveCounts = [...improve.matchAll(/- ([^:\n]+): \*\*(\d+)\*\*/g)].map((m) => `${m[1]}: ${m[2]}`);

// previous brief (from the branch this workflow publishes to) for week-over-week numbers
git("git fetch -q origin seo-report:refs/remotes/origin/seo-report");
const prev = git("git show origin/seo-report:weekly-brief.md");
const prevNum = (label) => Number((prev.match(new RegExp(`${label}: \\*\\*(\\d+)\\*\\*`)) || [])[1] ?? NaN);
const delta = (now, before) => (Number.isNaN(before) ? "first reading" : now === before ? "same as last week" : `${now > before ? "+" : ""}${now - before} vs last week (${before})`);

// employer leads (written Monday 05:17 by havn-leads.yml)
git("git fetch -q origin employer-leads:refs/remotes/origin/employer-leads");
const leadFiles = git("git ls-tree --name-only origin/employer-leads").split("\n").filter(Boolean);
const leadCsv = leadFiles.find((f) => /leads.*\.csv$/i.test(f));
const leadRows = leadCsv ? Math.max(0, git(`git show origin/employer-leads:${leadCsv}`).trim().split("\n").length - 1) : null;

const live = health?.liveJobs ?? pointer?.count ?? NaN;
const stale = health && health.newestNavHoursAgo > 48;
const problems = [];
if (missing) problems.push("The SEO report was not produced this week: check the Havn SEO check run in GitHub Actions.");
if (blocking > 0) problems.push(`SEO: ${blocking} blocking problem(s). See the SEO report on the seo-report branch.`);
if (health && health.ok === false) problems.push("Job feed health check says not OK.");
if (stale) problems.push(`Newest NAV job is ${health.newestNavHoursAgo} hours old: the feed may be stuck.`);
if (pointer && pointer.updated && Date.now() - Date.parse(pointer.updated) > 36 * 3600e3) problems.push(`Job index last updated ${pointer.updated}: older than 36 hours.`);

const md = `# Havn Monday brief, ${today}

**Where the problem is: ${problems.length ? problems[0] : "nowhere, nothing needs you from the automated checks."}**
${problems.slice(1).map((p) => `- ${p}`).join("\n")}

## Numbers (no sign-in needed)
- Live jobs: **${live}** (${delta(Number(live), prevNum("Live jobs"))})
- New jobs in the last 24 h: ${pointer?.new24h ?? "n/a"}; companies: ${pointer?.companies ?? "n/a"}; no-experience jobs: ${pointer?.noExperience ?? "n/a"}
- SEO verdict: ${verdict}
- Employer leads this week: ${leadRows ?? "not available"}${leadRows === null ? "" : " (drafts on the employer-leads branch, nothing sent)"}

## SEO things to improve (counts)
${improveCounts.length ? improveCounts.map((x) => `- ${x}`).join("\n") : "- none"}

## Needs you
- Joakim: read the lead drafts and send the ones you like. Nothing else unless a problem is shown above.
- Ana Maria: nothing from this brief. Socials are handled in the Tuesday pack.

## Still blocked on a sign-in
Supabase (analytics, profiles), Search Console, Instagram, TikTok, Meta Business Suite.

<!-- machine-readable, used next week -->
Live jobs: **${live}**
Blocking: **${blocking}**
`;
await mkdir(OUT.replace(/\/[^/]+$/, "") || ".", { recursive: true });
await writeFile(OUT, md);
console.log(md);
