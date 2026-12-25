/**
 * Creates a clean source copy without secrets, client data, .env files or Git
 * history: handover/clinic-setu-<date>/. Files come from Git's view of the
 * project (tracked + untracked-but-not-ignored), so ignored data never leaks.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const EXCLUDE = [/^\.env(\..*)?$/, /(^|\/)\.env(\.[^/]*)?$/, /^\.data\//, /^storage-local\//, /^handover\//, /^\.git\//, /\.(pem|key|p12|pfx)$/i];
const SECRET_PATTERNS = [
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /AUTH_SECRET=\S{16,}/,
  /ENCRYPTION_KEYS=v\d+:\S{20,}/,
  /S3_SECRET_ACCESS_KEY=\S{8,}/,
  /postgres(ql)?:\/\/[^:\s]+:[^@\s]{6,}@(?!localhost|127\.0\.0\.1|db[:/])/,
];

function main() {
  const date = new Date().toISOString().slice(0, 10);
  const target = path.resolve("handover", `clinic-setu-${date}`);
  rmSync(target, { recursive: true, force: true });
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((f) => !EXCLUDE.some((re) => re.test(f.replace(/\\/g, "/"))));
  const problems: string[] = [];
  let copied = 0;
  for (const file of files) {
    let st;
    try {
      st = statSync(file);
    } catch {
      continue; // deleted in working tree
    }
    if (!st.isFile()) continue;
    if (st.size < 2_000_000) {
      const text = readFileSync(file, "utf8");
      for (const re of SECRET_PATTERNS) if (re.test(text) && !file.endsWith(".env.example") && !file.startsWith("scripts/handover")) problems.push(`${file}: matches ${re}`);
    }
    const dest = path.join(target, file);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(file, dest);
    copied++;
  }
  if (problems.length) {
    rmSync(target, { recursive: true, force: true });
    console.error("Possible secrets found; handover not created:\n" + problems.join("\n"));
    process.exit(1);
  }
  console.log(`Handover copy created at ${target} (${copied} files). No .git, .env or client data included.`);
}

main();
