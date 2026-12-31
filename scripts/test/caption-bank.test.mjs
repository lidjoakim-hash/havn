import assert from "node:assert/strict";
import { BANK, check, plan } from "../caption-bank.mjs";
// every canned caption passes (pay one with a real figure)
for (const [k, b] of Object.entries(BANK)) for (const l of ["no", "en"]) assert.deepEqual(check(b[l].replace("{pay}", "3,7 %"), b.tags), [], k + l);
// planted violations are caught
assert.ok(check("Ingen erfaring nødvendig. Lagre 📌", ["#a", "#b", "#c"]).includes("no-experience claim"));
assert.ok(check("Lønn på alle jobber. Hva tror du?", ["#a", "#b", "#c"]).includes("pay promise"));
assert.ok(check("Ekstrahjelp! Lagre", ["#a", "#b", "#c"]).includes("Ekstrahjelp"));
assert.ok(check("Vi svarer alle. Hva tror du?", ["#a", "#b", "#c"]).includes("reply promise"));
assert.ok(check("Hva tror du? 350 kr", ["#a", "#b", "#c"]).includes("pay amount"));
assert.ok(check("Hva tror du?", ["#a", "#b"]).includes("needs exactly 3 hashtags"));
assert.ok(check("Trykk like! Hva?", ["#a", "#b", "#c"]).includes("asks for likes"));
assert.ok(check("Besøk oss", ["#a", "#b", "#c"]).includes("no save/comment CTA"));
// no pay figure -> pay post skipped, never invented
assert.ok(!plan({ start: "2027-01-05", days: 7 }).some((r) => r.theme === "pay"));
assert.ok(plan({ start: "2027-01-05", days: 7, pay: "3,7 %" })[0].theme === "pay");
assert.ok(plan({ start: "2027-01-05", days: 14, pay: "3,7 %" }).every((r) => !r.problems.length));
console.log("caption-bank: all tests passed");
