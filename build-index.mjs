// Havn job index builder. Runs every 30 minutes in GitHub Actions.
// Reads only what changed in the database since last time, adds pay/seniority/language info (pay-core.js),
// removes duplicates across sources, and writes a compact job index that the app loads from a free CDN.
// Usage: node build-index.mjs <dir with previous index>   (writes the new index to the same dir)
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";

const SUPABASE_URL = "https://cybrexiizqgbbtnddzjn.supabase.co";
const KEY = "sb_publishable_i0s_T4iaXgZLrvf_x_hX5g_fLkxvZGF";
const DIR = process.argv[2] || "index-out";
const now = Date.now();
const DAY = 86400000;
const ROWS_PER_FILE = 7000;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };

const { havnModerate } = new Function(`${await readFile(new URL("./moderation.js", import.meta.url), "utf8")};return { havnModerate };`)();
const { enrichPay, estimateAny, noExperienceOf } = new Function(`${await readFile(new URL("./pay-core.js", import.meta.url), "utf8")};return { enrichPay, estimateAny, noExperienceOf };`)();
await mkdir(DIR, { recursive: true });

// pages of 500 with retries: the database cancels slow statements (timeout), so keep each request small
// byId: page with "id greater than the last one" (path must end with order=id). A full read with row offsets
// makes the database re-walk every earlier row on each page, and the later pages hit the statement timeout.
async function getAll(path, size = 500, byId = false) {
  const out = [];
  let last = null;
  for (let from = 0; ; from += size) {
    const url = byId ? `${path}&limit=${size}${last === null ? "" : `&id=gt.${encodeURIComponent(last)}`}` : path;
    let res, err = "";
    for (let tries = 0; tries < 4; tries++) {
      res = await fetch(`${SUPABASE_URL}/rest/v1/${url}`, { headers: byId ? H : { ...H, Range: `${from}-${from + size - 1}`, "Range-Unit": "items" } });
      if (res.ok) break;
      err = await res.text();
      if (res.status < 500) break;
      await new Promise((r) => setTimeout(r, 3000 * (tries + 1)));
    }
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${err}`);
    const rows = await res.json(); out.push(...rows);
    if (rows.length < size) break;
    if (byId) last = rows[rows.length - 1].id;
  }
  return out;
}

// ---------- previous state ----------
let meta = {}; const prev = new Map();
try {
  meta = JSON.parse(await readFile(`${DIR}/meta.json`, "utf8"));
  for (const f of meta.raw || []) for (const o of JSON.parse(await readFile(`${DIR}/${f}`, "utf8"))) prev.set(o.id, o);
} catch { /* first run */ }

// A full re-read pulls every job and every ad text out of the database, so it is the one
// expensive run. Monthly instead of weekly: the hourly incremental run keeps things current.
const full = !meta.lastSync || !meta.fullAt || now - meta.fullAt > 30 * DAY || process.env.FULL === "1";
const since = new Date((meta.lastSync || 0) - 5 * 60000).toISOString(); // small overlap
const syncStart = Date.now();

// raw store: all imported jobs (not just shown ones), so incremental runs can rebuild everything
const raw = full ? new Map() : new Map([...prev]);
if (!full) {
  const del = await getAll(`job_deletions?select=id&at=gt.${encodeURIComponent(since)}`);
  for (const d of del) raw.delete(d.id);
}
// incremental runs sort by updated_at so the database can use its updated_at index (sorting by id timed out)
const changed = await getAll(`docs?collection=eq.jobs&select=id,data${full ? "&order=id" : `&updated_at=gt.${encodeURIComponent(since)}&order=updated_at.asc,id.asc`}`, 500, full);
// full ad texts (split off into "jobtext" for most sources) so every ad can be checked for discriminatory wording
// (looked up by id: jobtext has no updated_at index, and a filtered scan times out on the database)
const texts = new Map();
try {
  if (full) { for (const r of await getAll(`docs?collection=eq.jobtext&select=id,data&order=id`, 500, true)) texts.set(r.id, r.data || {}); }
  else {
    // only NEW jobs need their ad text fetched for the wording check; jobs already in the index keep their earlier result (saves most of the database egress)
    const ids = changed.filter((r) => r.data && r.data.hasText && !prev.has(r.id)).map((r) => r.id);
    for (let i = 0; i < ids.length; i += 60) {
      const list = ids.slice(i, i + 60).map((x) => `"${String(x).replace(/"/g, "")}"`).join(",");
      for (const r of await getAll(`docs?collection=eq.jobtext&select=id,data&id=in.(${encodeURIComponent(list)})`)) texts.set(r.id, r.data || {});
    }
  }
} catch (e) { console.log("Ad texts unavailable this run, keeping earlier checks:", String(e).slice(0, 200)); }
// owner decisions from the admin panel: { allow: {id: true}, block: {id: true} }
let mod = {};
try { const m = await getAll(`docs?collection=eq.site&id=eq.moderation&select=data`); mod = (m[0] && m[0].data) || {}; } catch { /* none yet */ }
const allow = mod.allow || {}, block = mod.block || {};
for (const r of changed) {
  if (!r.data || !r.data.source) { raw.delete(r.id); continue; } // jobs posted on Havn itself come live from the database
  const j = { id: r.id, ...r.data };
  // NAV sends deactivated ads as empty shells (no text, no link): those are expired, never show them
  if (j.source === "nav" && !j.applyUrl && !j.sourceUrl && !j.hasText && !String(j.description || "").trim()) { raw.delete(r.id); continue; }
  { const tx = texts.get(r.id) || {}; const hit = havnModerate([j.title, j.description, j.requirements, tx.description, tx.requirements].filter(Boolean).join(" \n "));
    const hadText = texts.has(r.id) || !!j.description, old = prev.get(r.id);
    if (hit && (hadText || hit.level === "hide")) j.mod = hit; else if (!hadText && old && old.mod) j.mod = old.mod; else if (hit) j.mod = hit; }
  delete j.description; delete j.requirements; delete j.benefits; delete j.h; delete j.keep; delete j._payDone;
  if (j.seniority === "") delete j.seniority;
  delete j.langs; delete j.payEst; delete j.paySrc;
  enrichPay(j);
  delete j._payDone;
  j.summary = String(j.summary || "").slice(0, 200);
  delete j.hints;
  raw.set(j.id, j);
}
// pay estimates depend only on title and place, so refresh them for every stored job (picks up estimate fixes without a full sync)
for (const j of raw.values()) if (j.paySrc === "est" && !(+j.salaryMin || +j.salaryMax)) { try { j.payEst = estimateAny(j); } catch { /* keep old */ } }
// re-check the "no experience needed" flag on every stored job: roles that need a degree, trade certificate or authorisation never qualify
for (const j of raw.values()) if (j.source && j.noExperience && !noExperienceOf(j.title, "ingen erfaring")) j.noExperience = false;
console.log(`${full ? "Full" : "Incremental"} sync: ${changed.length} changed, ${raw.size} imported jobs in store`);

// ---------- clean up + remove duplicates ----------
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\b(as|asa|ab|gmbh|ltd|inc|sa|srl|oy|aps|bv|llc|plc|ag)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const RANK = { ats: 1, nav: 2, jobtech: 3, remoteok: 4, jobicy: 5, arbeitnow: 6 };
const best = new Map(); let dupes = 0;
for (const j of raw.values()) {
  if (j.status && j.status !== "active") continue;
  if (j.country !== "Norway") continue; // Havn is Norway only
  if (/\b(germany|deutschland|sweden|sverige|denmark|danmark|finland|poland|netherlands|united kingdom|spain|france|usa|united states)\b/i.test(j.location || "")) continue; // location says another country
  if (/\bintern(e)? (utlysning|stilling)\b/i.test(j.title || "")) continue; // internal postings are only for the company's own staff
  if (block[j.id] || (j.mod && j.mod.level === "hide" && !allow[j.id])) continue;
  if (/^tj[äa]na\b|\bren provisjon\b|\bprovisionsbaserad\b|\bprovisjonsbasert\b/i.test(j.title || "")) continue; // commission-only sales spam // discriminatory ad (see moderation.js)
  if ((j.expiresAt || 0) < now) continue;
  if (j.source === "remoteok" && now - (j.createdAt || 0) > 21 * DAY) continue; // older RemoteOK ads are usually filled
  const key = `${norm(j.company)}|${norm(j.title)}|${j.workplace === "remote" ? "remote:" + (j.remoteFrom || "") : norm(j.location || j.country)}`;
  const cur = best.get(key);
  if (!cur) { best.set(key, j); continue; }
  dupes++;
  const a = RANK[j.source] || 9, b = RANK[cur.source] || 9;
  if (a < b || (a === b && (j.createdAt || 0) > (cur.createdAt || 0))) best.set(key, j);
}
const shown = [...best.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
// Havn never shows guessed pay: drop estimates, keep only pay the employer stated (in the ad fields or the ad text)
for (const j of shown) if (j.paySrc === "est") { delete j.payEst; delete j.paySrc; }
console.log(`Shown: ${shown.length} jobs (${dupes} duplicates removed)`);
const noExp = shown.filter((j) => j.noExperience).length, noExpRemote = shown.filter((j) => j.noExperience && j.workplace === "remote").length;
console.log(`"No experience needed" flag: ${noExp} jobs (${noExpRemote} remote)`);

// ---------- write ----------
for (const f of await readdir(DIR)) if (/^(jobs|raw)-\d+\.json$/.test(f)) await rm(`${DIR}/${f}`);
const COLS = ["id", "title", "company", "companyUrl", "category", "jobType", "seniority", "employerType", "workplace", "remoteFrom", "tz", "country", "location", "languages", "langs",
  "noExperience", "visa", "salaryMin", "salaryMax", "currency", "salaryPeriod", "payEst", "paySrc", "tier", "status", "verified", "source", "sourceUrl", "applyUrl", "createdAt", "expiresAt", "hasText", "summary", "_intl"];
const intl = (j) => {
  if (["jobicy", "arbeitnow", "ats", "remoteok"].includes(j.source)) return j.workplace === "remote" || (j.langs || []).includes("English");
  return (j.langs || []).includes("English") && !(j.langs || []).includes("Norwegian") && !(j.langs || []).includes("Swedish");
};
const files = [];
// first file = the newest 400 jobs (small, so phones can show the list fast), then big files
const cuts = [0, Math.min(400, shown.length)]; while (cuts[cuts.length - 1] < shown.length) cuts.push(Math.min(cuts[cuts.length - 1] + ROWS_PER_FILE, shown.length));
for (let k = 0; k + 1 < cuts.length; k++) {
  const rows = shown.slice(cuts[k], cuts[k + 1]).map((j) => COLS.map((c) => {
    const v = c === "_intl" ? intl(j) : j[c];
    return v === "" || v === false || v === 0 || v === undefined || (Array.isArray(v) && !v.length) ? null : v;
  }));
  const f = `jobs-${files.length}.json`;
  await writeFile(`${DIR}/${f}`, JSON.stringify({ cols: COLS, rows }));
  files.push(f);
}
// raw store for the next run (includes duplicates and not-shown jobs)
const rawFiles = []; const all = [...raw.values()];
for (let i = 0; i < all.length; i += 10000) { const f = `raw-${rawFiles.length}.json`; await writeFile(`${DIR}/${f}`, JSON.stringify(all.slice(i, i + 10000))); rawFiles.push(f); }
await rm(`${DIR}/raw.json`, { force: true });

// list for the owner's admin panel: every open ad the check flagged, with the owner's decision
const flagged = [...raw.values()].filter((j) => j.mod && (!j.status || j.status === "active") && (j.expiresAt || 0) >= now)
  .map((j) => ({ id: j.id, title: j.title, company: j.company, source: j.source, url: j.sourceUrl || j.applyUrl || "", ...j.mod, decision: block[j.id] ? "hidden" : allow[j.id] ? "shown" : j.mod.level === "hide" ? "hidden" : "shown" }))
  .sort((a, b) => (a.level === b.level ? 0 : a.level === "hide" ? -1 : 1));
await writeFile(`${DIR}/flagged.json`, JSON.stringify(flagged));
const bySource = {}; for (const j of shown) bySource[j.source] = (bySource[j.source] || 0) + 1;
const newMeta = { lastSync: syncStart, fullAt: full ? syncStart : meta.fullAt, updated: new Date().toISOString(), count: shown.length, duplicatesRemoved: dupes,
  bySource, new24h: shown.filter((j) => now - (j.createdAt || 0) < DAY).length, remote: shown.filter((j) => j.workplace === "remote").length,
  noExperience: noExp, noExperienceRemote: noExpRemote, companies: new Set(shown.map((j) => norm(j.company))).size, countries: new Set(shown.map((j) => j.country).filter(Boolean)).size, flagged: flagged.length, flaggedHidden: flagged.filter((f) => f.decision === "hidden").length, files, raw: rawFiles };
await writeFile(`${DIR}/meta.json`, JSON.stringify(newMeta, null, 1));
console.log(JSON.stringify({ ...newMeta, files: files.length, raw: rawFiles.length }));
