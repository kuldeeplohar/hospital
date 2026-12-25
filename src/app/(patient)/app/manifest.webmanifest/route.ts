import { currentTenant } from "@/shared/auth/context";
import { createTenantContainer } from "@/shared/container";

export const dynamic = "force-dynamic";

/** Per-clinic web app manifest, scoped to the patient app only. */
export async function GET() {
  const tenant = await currentTenant();
  if (!tenant) return new Response("Not found", { status: 404 });
  const profile = await createTenantContainer(tenant.db).settings.get("clinic.profile");
  const name = profile.displayName || tenant.client.name;
  return Response.json(
    {
      name, short_name: name.slice(0, 12), start_url: "/app", scope: "/app/", display: "standalone", background_color: "#ffffff", theme_color: "#0f766e",
      icons: [
        { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" } },
  );
}
