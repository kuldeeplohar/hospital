import type { PlatformActor } from "@/modules/platform/services/client.service";

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1]!.startsWith("--")) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

export function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

export const cliActor: PlatformActor = {
  userId: "system:cli",
  name: "CLI",
  platformRole: "SUPER_ADMIN",
  ip: null,
  requestId: `cli-${Date.now()}`,
};
