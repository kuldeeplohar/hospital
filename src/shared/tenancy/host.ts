export type HostKind = { kind: "platform" } | { kind: "admin" } | { kind: "client"; hostname: string };

/** Classifies a Host header against the platform root host. */
export function classifyHostname(hostHeader: string | null, root: string): HostKind {
  const host = (hostHeader ?? "").toLowerCase().trim();
  const hostname = host.split(":")[0] ?? "";
  const rootName = root.split(":")[0] ?? "";
  if (!hostname || hostname === rootName || hostname === `www.${rootName}`) return { kind: "platform" };
  if (hostname === `admin.${rootName}`) return { kind: "admin" };
  return { kind: "client", hostname };
}
