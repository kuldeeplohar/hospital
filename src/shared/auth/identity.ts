import "server-only";
import { auth } from "./auth";

/**
 * Creates staff identities in the control database (Better Auth tables).
 * Used by staff management and client provisioning, never by self sign-up.
 */
export interface IdentityService {
  ensureUser(input: { email: string; name: string; password?: string }): Promise<{ userId: string; created: boolean }>;
  setPassword(userId: string, password: string): Promise<void>;
}

export const identityService: IdentityService = {
  async ensureUser({ email, name, password }) {
    const ctx = await auth().$context;
    const normalized = email.toLowerCase();
    const existing = await ctx.internalAdapter.findUserByEmail(normalized);
    if (existing) return { userId: existing.user.id, created: false };
    if (!password) throw new Error("A password is required for a new user");
    const user = await ctx.internalAdapter.createUser({ email: normalized, name, emailVerified: true }, { method: "admin" });
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await ctx.password.hash(password),
    });
    return { userId: user.id, created: true };
  },
  async setPassword(userId, password) {
    const ctx = await auth().$context;
    await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(password));
  },
};
