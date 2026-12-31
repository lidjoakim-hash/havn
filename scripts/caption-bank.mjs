// Havn caption + hashtag bank. Needs no sign-in. Posts and sends nothing.
//   node scripts/caption-bank.mjs [--start 2027-01-05] [--days 7] [--pay "3,7 % (295 av 7 959)"]
// Writes out/caption-bank.md: one caption per day (Norwegian + English), 3 hashtags, 19:00.
// Rules (Operating Plan): only what Havn has today (jobs from many platforms in one place, Norway only);
// no guessed pay, no "no experience", no Ekstrahjelp, no reply promise; save/comment CTA, no "like" ask; 3 hashtags.
// The pay theme is only used when --pay carries a real figure; otherwise it is skipped, never invented.
import { writeFile, mkdir } from "node:fs/promises";

export const BANK = {
  pay: { format: "Carousel", no: "Lønn står på få annonser. Her er tallet: {pay} av jobbene på Havn viser lønn fra arbeidsgiver. Lagre denne 📌 Hva skulle du ønske stod i annonsen? Skriv det under.", en: "Pay is stated on few ads. The number: {pay} of the jobs on Havn show employer-stated pay. Save this 📌 What do you wish the ad said? Tell us below.", tags: ["#jobbsøk", "#lønn", "#jobbtips"], needs: "pay" },
  all: { format: "Single image", no: "Én side i stedet for ti. Havn samler jobber fra mange plattformer i Norge: havncareerhub.com Hvilken by leter du i? 👇", en: "One site instead of ten. Havn collects jobs from many platforms in Norway: havncareerhub.com Which city are you searching in? 👇", tags: ["#jobbsøk", "#norge", "#jobb"] },
  stavanger: { format: "Single image", no: "Leter du etter jobb i Stavanger? Velg sted og type jobb på Havn og se jobber fra mange plattformer: havncareerhub.com Hva leter du etter? 👇", en: "Looking for a job in Stavanger? Pick a place and job type on Havn and see jobs from many platforms: havncareerhub.com What are you looking for? 👇", tags: ["#stavanger", "#jobbsøk", "#rogaland"] },
  remote: { format: "Carousel", no: "Hjemmekontor eller kontor? Søk på sted og type jobb på Havn og se jobber fra mange plattformer: havncareerhub.com Lagre denne 📌 Hva er viktigst for deg i en jobb?", en: "Home office or office? Search by place and job type on Havn and see jobs from many platforms: havncareerhub.com Save this 📌 What matters most to you in a job?", tags: ["#hjemmekontor", "#jobbsøk", "#norge"] },
  founder: { format: "Reel (Joakim)", no: "Jeg heter Joakim og er fra Stavanger. Jeg har laget Havn: jobber fra mange nettsider på ett sted. Siden er ny. Hva savner du? Skriv det under, så bygger jeg det. havncareerhub.com", en: "I'm Joakim from Stavanger. I built Havn: jobs from many sites in one place. It's new, so tell me what you're missing.", tags: ["#jobbsøk", "#stavanger", "#norge"] },
  tip: { format: "Carousel", no: "Lagre denne før du søker neste jobb 📌 Hvilket tips fikk du mest bruk for? Skriv det under.", en: "Save this before your next application 📌 Which tip helped you most? Tell us below.", tags: ["#jobbtips", "#jobbsøk", "#cv"] },
  interview: { format: "Carousel", no: "Lagre denne før neste intervju 📌 Hvilket spørsmål glemmer du å stille? Skriv det under.", en: "Save this before your next interview 📌 Which question do you forget to ask? Tell us below.", tags: ["#jobbintervju", "#jobbtips", "#jobbsøk"] },
};
const ROTATION = ["pay", "all", "stavanger", "remote", "founder", "tip", "interview"];

// Rule check: returns the list of problems (empty = ok).
export function check(text, tags, { payGiven = false } = {}) {
  const p = [];
  const all = text + " " + tags.join(" ");
  if (tags.length !== 3) p.push("needs exactly 3 hashtags");
  if (tags.some((t) => !/^#[\p{L}\d]+$/u.test(t))) p.push("bad hashtag");
  if (/ingen erfaring|no experience|uten erfaring|without experience/i.test(all)) p.push("no-experience claim");
  if (/ekstrahjelp/i.test(all)) p.push("Ekstrahjelp");
  if (/romania|romanian|rumen/i.test(all)) p.push("Romania");
  if (/vi svarer alle|answer everyone|svar garantert|guarante|garanter/i.test(all)) p.push("reply promise");
  if (/lønn (på|vises på) alle|pay on every|every job (shows|has) pay|estimert lønn|estimated pay|se lønna før/i.test(all)) p.push("pay promise");
  if (/\bkr\b|\bNOK\b|\d\s?000\s?(kr|nok)/i.test(all)) p.push("pay amount");
  if (/(like|lik) (this|denne|oss)|trykk like|\bgiveaway\b/i.test(all)) p.push("asks for likes");
  if (!/(lagre|save|skriv|tell us|tell me|hvilken|hva|which|what)/i.test(text)) p.push("no save/comment CTA");
  if (/\{pay\}/.test(text)) p.push("pay figure missing");
  if (/pay|lønn/i.test(text) && !payGiven && !/lønn står på få/i.test(text)) { /* neutral mentions allowed */ }
  return p;
}

export function plan({ start, days = 7, pay = "" }) {
  const d0 = new Date(start + "T12:00:00Z");
  const themes = ROTATION.filter((k) => BANK[k].needs !== "pay" || pay);
  return Array.from({ length: days }, (_, i) => {
    const key = themes[i % themes.length], b = BANK[key];
    const sub = (s, en) => s.replace("{pay}", en ? pay.replace(/ av /g, " of ") : pay);
    const d = new Date(d0.getTime() + i * 864e5);
    const row = { date: d.toISOString().slice(0, 10), time: "19:00", theme: key, format: b.format, no: sub(b.no), en: sub(b.en, true), tags: b.tags };
    row.problems = [...check(row.no, row.tags, { payGiven: !!pay }), ...check(row.en, row.tags, { payGiven: !!pay })];
    return row;
  });
}

async function main() {
  const a = process.argv.slice(2), g = (k, d) => { const i = a.indexOf("--" + k); return i >= 0 ? a[i + 1] : d; };
  const start = g("start", new Date(Date.now() + 864e5).toISOString().slice(0, 10)), days = +g("days", 7), pay = g("pay", "");
  const rows = plan({ start, days, pay });
  const bad = rows.filter((r) => r.problems.length);
  let md = `# Caption bank ${start} (${days} days)\n\n**Drafts only. Nothing is posted.** Ana Maria reviews, edits, schedules. 3 hashtags per post, 19:00. ${pay ? "Pay figure supplied: " + pay + "." : "No pay figure supplied, so the pay post is skipped."} ${bad.length ? "**" + bad.length + " blocked by the rule check.**" : "All drafts pass the rule check."}\n\n`;
  for (const r of rows) md += `### ${r.date} ${r.time} · ${r.format} · ${r.theme}\n${r.problems.length ? "**BLOCKED: " + r.problems.join(", ") + "**\n" : ""}NO: ${r.no}\nEN: ${r.en}\nHashtags: ${r.tags.join(" ")}\n\n`;
  await mkdir("out", { recursive: true }); await writeFile("out/caption-bank.md", md);
  console.log(`${rows.length} captions, ${bad.length} blocked -> out/caption-bank.md`);
  if (bad.length) process.exit(1);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
