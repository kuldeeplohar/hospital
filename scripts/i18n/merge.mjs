// Deep-merges a fragment { en: {...}, hi: {...} } into the translation files.
import fs from "node:fs";
import path from "node:path";
const frag = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
function merge(a, b) { for (const [k, v] of Object.entries(b)) { if (v && typeof v === "object" && !Array.isArray(v)) { a[k] = merge(a[k] && typeof a[k] === "object" ? a[k] : {}, v); } else a[k] = v; } return a; }
for (const lang of ["en", "hi"]) {
  const file = path.join("src/shared/i18n", `${lang}.json`);
  const cur = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify(merge(cur, frag[lang]), null, 2) + "\n");
}
function keys(o, p = "") { return Object.entries(o).flatMap(([x, v]) => (typeof v === "object" ? keys(v, p + x + ".") : [p + x])); }
const en = new Set(keys(JSON.parse(fs.readFileSync("src/shared/i18n/en.json", "utf8"))));
const hi = new Set(keys(JSON.parse(fs.readFileSync("src/shared/i18n/hi.json", "utf8"))));
const missing = [...en].filter((k) => !hi.has(k)), extra = [...hi].filter((k) => !en.has(k));
if (missing.length || extra.length) { console.error("Mismatch", { missing, extra }); process.exit(1); }
console.log("merged; keys:", en.size);
