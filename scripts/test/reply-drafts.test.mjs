import assert from "node:assert/strict";
import { classify, draft, violates, parse, lang } from "../reply-drafts.mjs";
const eq = (t, k) => assert.equal(classify(t), k, t);
eq("Takk, så bra! 🔥", "praise"); eq("Hvor mye betaler dette?", "personal"); eq("Is this a scam?", "personal");
eq("follow me for crypto", "spam"); eq("Do you have english?", "english"); eq("@ana @per", "tag");
eq("Hvordan finner jeg jobber i Stavanger?", "how"); eq("Jeg savner filter for deltid", "missing");
eq("Does it need work permit?", "personal"); eq("Jeg har søkt på 40 jobber og venter fortsatt", "story");
assert.equal(draft("Is this a scam?").reply, ""); assert.equal(draft("follow me for crypto").reply, "");
assert.equal(lang("Hvordan finner jeg jobb"), "no"); assert.equal(lang("Great work, thanks"), "en");
assert.ok(draft("Thank you, great site!").reply.includes("Thank you"));
// every canned reply must pass the rule check
for (const t of ["Takk!", "Thanks great", "Hvordan finner jeg jobb?", "Jeg savner noe", "english?", "@a", "bare en kommentar"]) assert.ok(!violates(draft(t).reply), t);
assert.ok(violates("Lønn vises på alle jobber")); assert.ok(violates("No experience needed")); assert.ok(violates("We answer everyone"));
assert.equal(parse("@kari: hei\nbare tekst", "x.txt")[0].user, "kari");
console.log("reply-drafts: all tests passed");
