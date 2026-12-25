// Lists translation keys used as string literals in src/ that are missing from en.json or hi.json.
// Dynamic keys (template strings) are not checked; keep their families complete by hand.
import fs from "node:fs";
import path from "node:path";
const flat = (o, p = "", out = new Set()) => { for (const [k, v] of Object.entries(o)) { if (v && typeof v === "object") flat(v, `${p}${k}.`, out); else out.add(p + k); } return out; };
const en = flat(JSON.parse(fs.readFileSync("src/shared/i18n/en.json", "utf8")));
const hi = flat(JSON.parse(fs.readFileSync("src/shared/i18n/hi.json", "utf8")));
const roots = new Set([...en].map((k) => k.split(".")[0]));
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== "generated") walk(p); } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) files.push(p); } })("src");
const missing = new Map();
const re = /["']((?:[a-z]+)(?:\.[A-Za-z0-9_]+)+)["']/g;
for (const f of files) {
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(re)) {
    const key = m[1];
    if (!roots.has(key.split(".")[0])) continue;
    // Skip audit action names, permissions and similar: only flag keys whose parent is a known group.
    const parent = key.split(".").slice(0, -1).join(".");
    const known = [...en].some((k) => k.startsWith(parent + "."));
    if (!known && key.split(".").length > 2) continue;
    if (!en.has(key) || !hi.has(key)) missing.set(key, f);
  }
}
for (const [k, f] of missing) console.log(`${k}\t${f}`);
console.log(`missing: ${missing.size}`);
