// Havn weekly SEO health check. Runs in GitHub Actions (Mondays) or by hand: node scripts/seo-check.mjs
// Needs no sign-in: it reads the built static pages in this repo and writes seo-report.md.
// Checks: title and meta description present and not too long, one canonical per page, canonical matches the URL,
// duplicate titles, thin category/city pages, sitemap URLs that have no page, pages missing from the sitemap,
// non-Norway or Romanian leftovers, and the brand name in titles. Nothing is changed or published.
import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = process.env.SITE_DIR || ".";
const OUT = process.env.OUT_FILE || "seo-report.md";
const SITE = "https://havncareerhub.com";
const PAGE_DIRS = ["by", "en", "jobs", "blog", "job"]; // job pages are sampled (there are thousands)
const JOB_SAMPLE = Number(process.env.JOB_SAMPLE || 400);
const today = new Date().toISOString().slice(0, 10);

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const pick = (html, re) => { const m = html.match(re); return m ? decode(m[1].trim()) : ""; };

async function walk(dir, depth = 0) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 3) out.push(...(await walk(p, depth + 1)));
    else if (e.isFile() && e.name === "index.html") out.push(p);
  }
  return out;
}

const urlOf = (file) => {
  const rel = path.relative(ROOT, path.dirname(file)).split(path.sep).join("/");
  return rel ? `${SITE}/${rel}/` : `${SITE}/`;
};

const files = [path.join(ROOT, "index.html")].filter(existsSync);
for (const d of PAGE_DIRS) {
  let list = await walk(path.join(ROOT, d));
  if (d === "job") list = list.sort().filter((_, i, a) => i % Math.max(1, Math.floor(a.length / JOB_SAMPLE)) === 0).slice(0, JOB_SAMPLE);
  files.push(...list);
}

const issues = { noTitle: [], longTitle: [], noDesc: [], longDesc: [], canon: [], canonMismatch: [], thin: [], noindexInSitemap: [], nonNorway: [], noBrand: [], payPromise: [] };
const titles = new Map();
const pages = new Set();
let checked = 0;

for (const f of files) {
  const html = await readFile(f, "utf8");
  const url = urlOf(f);
  pages.add(url);
  checked++;
  const title = pick(html, /<title>([^<]*)<\/title>/i);
  const desc = pick(html, /<meta name="description" content="([^"]*)"/i);
  const canons = [...html.matchAll(/<link rel="canonical" href="([^"]*)"/gi)].map((m) => m[1]);
  const isJob = url.includes("/job/");
  if (!title) issues.noTitle.push(url);
  else {
    if (title.length > 65) issues.longTitle.push(`${url} (${title.length})`);
    if (!isJob) titles.set(title, [...(titles.get(title) || []), url]);
    if (!isJob && !/havn/i.test(title) && url !== `${SITE}/`) issues.noBrand.push(url);
  }
  if (!desc) issues.noDesc.push(url);
  else if (desc.length > 170) issues.longDesc.push(`${url} (${desc.length})`);
  if (canons.length !== 1) issues.canon.push(`${url} (${canons.length} canonicals)`);
  else if (canons[0] !== url) issues.canonMismatch.push(`${url} -> ${canons[0]}`);
  if (/\/ro\/|lucru-in-norvegia/i.test(html)) issues.nonNorway.push(`${url} (Romanian link)`);
  // Havn never promises or guesses pay: pay is shown only when the employer states it (decision 24 Nov).
  if (/pay (is )?shown on (every|all)|pay on every job(?! posted)|lønn (vises )?på (alle|hver) jobb|estimated (pay|salary)|estimert lønn/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, ""))) issues.payPromise.push(url);
  if (!isJob && /international jobs|all countries/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, ""))) issues.nonNorway.push(`${url} ("international"/"all countries" wording)`);
  if (/\/by\/|\/jobs-in\/|\/en\/jobs-in\//.test(url) && !/\/by\/$/.test(url)) {
    const n = Number((html.match(/"numberOfItems":(\d+)/) || [])[1] ?? NaN);
    if (!Number.isNaN(n) && n < 3) issues.thin.push(`${url} (${n} jobs)`);
  }
}

const dupTitles = [...titles.entries()].filter(([, u]) => u.length > 1);

// Sitemap cross-check (non-job pages only; job URLs are covered by the job index workflow)
const sm = existsSync(path.join(ROOT, "sitemap.xml")) ? await readFile(path.join(ROOT, "sitemap.xml"), "utf8") : "";
const smUrls = new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
const smNonJob = [...smUrls].filter((u) => !u.includes("/job/"));
const smMissingPage = smNonJob.filter((u) => {
  const rel = u.replace(SITE, "").replace(/^\//, "");
  return !existsSync(path.join(ROOT, rel, "index.html")) && !existsSync(path.join(ROOT, rel));
});
const pageNotInSitemap = [...pages].filter((u) => !u.includes("/job/") && !smUrls.has(u) && !u.endsWith("/blog/"));

const readJson = async (f) => { try { return JSON.parse(await readFile(path.join(ROOT, f), "utf8")); } catch { return null; } };
const health = await readJson("health.json"), pointer = await readJson("data/pointer.json");
const readings = `## Weekly readings for the tracker (no sign-in)
- Live jobs on board: ${health?.liveJobs ?? "n/a"} (index: ${pointer?.count ?? "n/a"}, new in 24h: ${pointer?.new24h ?? "n/a"}, index updated ${pointer?.updated ?? "n/a"})
- Static pages checked: ${checked}; non-job sitemap URLs: ${smNonJob.length}
`;

const sec = (title, list, max = 15) =>
  list.length === 0 ? `- ${title}: none\n` : `- ${title}: **${list.length}**\n${list.slice(0, max).map((x) => `  - ${x}`).join("\n")}${list.length > max ? `\n  - …and ${list.length - max} more` : ""}\n`;

const blocking = issues.noTitle.length + issues.canon.length + issues.canonMismatch.length + issues.nonNorway.length + issues.payPromise.length + smMissingPage.length;
const md = `# Havn SEO health check, ${today}

Checked ${checked} pages (job pages sampled at ${JOB_SAMPLE}), ${smNonJob.length} non-job sitemap URLs. Nothing was changed.

**Verdict: ${blocking === 0 ? "no blocking problems" : `${blocking} blocking problem(s), fix first`}**

## Blocking
${sec("Pages without title", issues.noTitle)}${sec("Pages with 0 or 2+ canonicals", issues.canon)}${sec("Canonical differs from the page URL", issues.canonMismatch)}${sec("Romanian / international leftovers", issues.nonNorway)}${sec("Sitemap URLs with no page", smMissingPage)}${sec("Pages promising pay on every job or showing estimated pay", issues.payPromise)}
## Improve
${sec("Titles over 65 characters", issues.longTitle)}${sec("Descriptions over 170 characters", issues.longDesc)}${sec("Pages without description", issues.noDesc)}${sec("Category/city pages without \"Havn\" in the title", issues.noBrand)}${sec("City/category pages with fewer than 3 jobs (thin)", issues.thin)}${sec("Duplicate titles", dupTitles.map(([t, u]) => `"${t}" on ${u.length} pages, e.g. ${u[0]}`))}${sec("Pages not in the sitemap", pageNotInSitemap)}
${readings}
## Needs a sign-in (not checked here)
Search Console clicks, impressions, indexed pages and queries. Once Joakim is signed in to Search Console, add them to this report.
`;
await writeFile(OUT, md);
console.log(md.split("\n").slice(0, 12).join("\n"));
console.log(`\nWrote ${OUT}`);
process.exit(0);
