/**
 * Creates the platform super admin on a fresh server (production has no demo seed).
 *
 *   npm run platform:super-admin -- --email you@example.com --name "Your Name"
 *
 * Forgotten password (sets a new one and signs the account out everywhere):
 *
 *   npm run platform:super-admin -- --email you@example.com --reset-password
 *
 * The password is asked for on the terminal (not shown, not stored in shell
 * history), or read from SUPER_ADMIN_PASSWORD when set. Running it again for an
 * existing email only makes sure the account is a super admin; it never changes
 * the password. Two-step verification is set up at the first sign-in.
 */
import "./_env";
import { createInterface } from "node:readline";
import { identityService } from "@/shared/auth/identity";
import { controlContainer } from "@/shared/control-container";
import { controlDb } from "@/shared/db/control";
import { checkEmail, checkPassword } from "@/shared/validation/checks";
import { arg, flag } from "./_cli";

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let asked = false;
    out._writeToOutput = (s: string) => {
      if (!asked) {
        out.output.write(s);
        asked = true;
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function askNewPassword(): Promise<string> {
  const password = process.env.SUPER_ADMIN_PASSWORD ?? (await askHidden("Password (12+ characters, hidden): "));
  if (checkPassword(password)) throw new Error("Password not accepted: use 12 to 128 characters and not a common password.");
  if (!process.env.SUPER_ADMIN_PASSWORD && (await askHidden("Type the password again: ")) !== password) throw new Error("The two passwords do not match.");
  return password;
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  if (!email || checkEmail(email)) throw new Error("Pass a valid --email you@example.com");
  const container = controlContainer();
  const existing = await container.repos.users.findByEmail(email);

  if (flag("reset-password")) {
    if (!existing?.platformRole) throw new Error("No platform account with this email. Check the email, or create one without --reset-password.");
    await identityService.setPassword(existing.id, await askNewPassword());
    // Sign out everywhere: whoever had a session with the old password loses it.
    const { count } = await controlDb().session.deleteMany({ where: { userId: existing.id } });
    console.log(`New password set for ${email}; ${count} session(s) signed out. Two-step verification is unchanged.`);
    process.exit(0);
  }

  const name = arg("name")?.trim();
  if (!name) throw new Error('Pass --name "Your Name"');
  let userId: string;
  if (existing) {
    userId = existing.id;
    console.log("This email already has an account; its password is not changed (use --reset-password for that).");
  } else {
    userId = (await identityService.ensureUser({ email, name, password: await askNewPassword() })).userId;
  }
  await container.repos.users.setPlatformRole(userId, "SUPER_ADMIN");
  console.log(`Super admin ready: ${email}. Sign in on the admin address; two-step setup is asked at the first sign-in.`);
  process.exit(0);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
