// Havn comment/DM reply drafter. Needs no sign-in. Sends and posts nothing.
//   node scripts/reply-drafts.mjs comments.txt            (one comment per line, optional "@name: text")
//   node scripts/reply-drafts.mjs comments.json           ([{user,text,where}])
// Writes out/reply-drafts.md. Ana Maria reads it, edits, and pastes replies herself.
// Sensitive threads are marked PERSONAL and get no draft: Joakim or Ana Maria answer those by hand.
// Marketing rules baked in: no pay promises or guessed pay, no "no experience" or Ekstrahjelp claims,
// no reply promise, Norway only. Only what Havn has today: one place with jobs from many platforms.
import { readFile, writeFile, mkdir } from "node:fs/promises";

const IN = process.argv[2] || process.env.COMMENTS_FILE;
const OUT = process.env.REPLY_OUT || "out/reply-drafts.md";

export const PERSONAL = /(scam|svindel|fraud|lawsuit|lawyer|advokat|politi|police|report(ed)?|anmeld|gdpr|personvern|slett (meg|dataene)|delete my (data|account)|privacy|diskrimin|discriminat|racis|rasis|harass|trakass|suicid|deprimert|depress|kill|drep|hate|hat deg|fuck|faen|nude|address|adresse|fødselsnummer|personnummer|\b\d{11}\b|@[\w.-]+\.\w{2,})/i;
export const SPAM = /(follow (me|back)|f4f|dm me for|crypto|bitcoin|forex|investment|casino|\bbet(ting)?\b|onlyfans|promo code|check my (page|profile)|gratis følgere|earn \$|make money fast)/i;
const NB = /\b(jeg|ikke|og|det|som|har|på|jobb|søk|deg|meg|hva|hvor|hvordan|takk|veldig|finnes|savner|bra|kan|må|noen|en|et|til|for|med|er)\b/gi;
const EN = /\b(the|and|is|are|you|your|job|jobs|how|what|where|thanks|thank|great|can|do|does|any|looking|work|norway|english)\b/gi;
export const lang = (t) => ((t.match(NB) || []).length > (t.match(EN) || []).length ? "no" : "en");

// Words that must never appear in a draft (see Operating Plan rules).
export const BANNED = [/\bkr\b|\bNOK\b|\bper time\b|\blønn\b|\bsalary\b|\bpay\b(?! not)/i, /ingen erfaring|no experience/i, /ekstrahjelp/i, /\bromania\b|\bromanian\b|rumen/i, /vi svarer alle|answer everyone|guarante|garanter/i];
export const violates = (s) => BANNED.some((r) => r.test(s));

const R = {
  praise: { no: "Tusen takk, det varmer! Siden er ny, så si gjerne fra hvis noe mangler. 🙌", en: "Thank you, that means a lot! The site is new, so tell us if anything is missing. 🙌" },
  missing: { no: "Takk for tips! Jeg noterer det. Hva ville du helst hatt først?", en: "Thanks for the idea! I'm noting it down. What would you want most?" },
  how: { no: "Gå til havncareerhub.com, velg sted og type jobb, så ser du jobber fra mange plattformer på ett sted. Sitter du fast, skriv hva du leter etter.", en: "Go to havncareerhub.com, pick a place and job type and you'll see jobs from many platforms in one place. If you get stuck, tell us what you're looking for." },
  english: { no: "Ja, siden finnes på engelsk også: havncareerhub.com", en: "Yes, the site works in English too: havncareerhub.com" },
  tag: { no: "Takk for at du tagger! 🙏", en: "Thanks for tagging! 🙏" },
  story: { no: "Kjenner meg igjen, det er slitsomt. Hva er det verste med å lete etter jobb?", en: "That sounds familiar, it's tiring. What's the hardest part of searching for work?" },
  other: { no: "Takk for kommentaren! 🙌", en: "Thanks for your comment! 🙌" },
};
export function classify(text) {
  const t = text.trim();
  if (!t) return "skip";
  if (SPAM.test(t)) return "spam";
  if (PERSONAL.test(t)) return "personal";
  if (/(lønn|salary|pay|betal|how much|hvor mye)/i.test(t)) return "personal"; // pay questions: a human answers, never guessed
  if (/(experience|erfaring|ekstrahjelp|svar|reply|ghost|visa|work permit|oppholdstillatelse|arbeidstillatelse)/i.test(t)) return "personal"; // claims or legal: human
  if (/^(@\w[\w.]*\s*)+$/.test(t)) return "tag";
  if (/(english|engelsk)/i.test(t)) return "english";
  if (/(how|hvordan|where|hvor|link|lenke|hvor finner|sted)\b.*\?|\?.*(link|lenke)/i.test(t)) return "how";
  if (/(savner|mangler|add|legg til|wish|burde|kunne|feature|why not|hvorfor ikke|idea|forslag)/i.test(t)) return "missing";
  if (/(thank|takk|great|bra|nice|love|elsker|fin|top|awesome|flott|kult|🔥|❤️|🙌)/i.test(t)) return "praise";
  if (/(venter|waiting|ingen svar|never (heard|hear)|søkt på|applied to)/i.test(t)) return "story";
  return "other";
}
export function draft(text) {
  const kind = classify(text);
  if (kind === "spam") return { kind, reply: "", note: "Do not reply. Hide or delete." };
  if (kind === "skip") return { kind, reply: "", note: "Empty." };
  if (kind === "personal") return { kind, reply: "", note: "PERSONAL: answer by hand (pay, experience, replies, permits, complaints, privacy). No draft on purpose." };
  const reply = R[kind][lang(text)];
  if (violates(reply)) return { kind, reply: "", note: "Draft blocked by rule check. Write by hand." };
  return { kind, reply, note: "" };
}
export function parse(raw, name) {
  if (/\.json$/i.test(name)) return JSON.parse(raw).map((c) => ({ user: c.user || "", text: c.text || "", where: c.where || "" }));
  return raw.split(/\r?\n/).filter((l) => l.trim()).map((l) => { const m = l.match(/^@?([\w.]+):\s*(.*)$/); return m ? { user: m[1], text: m[2], where: "" } : { user: "", text: l.trim(), where: "" }; });
}
async function main() {
  if (!IN) { console.error("Usage: node scripts/reply-drafts.mjs <comments.txt|json>"); process.exit(2); }
  const items = parse(await readFile(IN, "utf8"), IN);
  const rows = items.map((c) => ({ ...c, ...draft(c.text) }));
  const n = (k) => rows.filter((r) => r.kind === k).length;
  const human = rows.filter((r) => r.kind === "personal").length, spam = n("spam");
  const drafted = rows.filter((r) => r.reply).length;
  let md = `# Reply drafts ${new Date().toISOString().slice(0, 10)}\n\n**${rows.length} comments: ${drafted} drafted, ${human} personal (by hand), ${spam} spam.** Nothing is sent. Edit so it sounds like you, then paste.\n\n`;
  rows.forEach((r, i) => { md += `### ${i + 1}. ${r.user ? "@" + r.user : "comment"} (${r.kind})\n> ${r.text}\n\n${r.reply ? "Draft: " + r.reply : r.note}\n\n`; });
  await mkdir("out", { recursive: true }); await writeFile(OUT, md);
  console.log(`${rows.length} comments: ${drafted} drafted, ${human} personal, ${spam} spam -> ${OUT}`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
