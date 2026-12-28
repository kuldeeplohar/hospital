import "server-only";
import { classifyHost } from "./resolve";

/** Landing page for a signed-in user on this host: the admin console on the admin host, else the clinic dashboard. */
export function homePathForHost(hostHeader: string | null): "/admin" | "/dashboard" {
  return classifyHost(hostHeader).kind === "admin" ? "/admin" : "/dashboard";
}
