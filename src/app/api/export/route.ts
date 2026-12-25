import { checkAccess, loadClinicContext } from "@/shared/auth/context";
import { failureToError } from "@/shared/action";
import { toErrorBody } from "@/shared/errors";
import { istDate } from "@/shared/dates";
import { ZipWriter } from "@/shared/zip";

export const dynamic = "force-dynamic";

/** Full data export as a ZIP. Allowed in read-only mode: export must always work. */
export async function GET() {
  const loaded = await loadClinicContext();
  if (!loaded.ok) {
    const { status, body } = toErrorBody(failureToError(loaded.failure), "export");
    return Response.json(body, { status });
  }
  const { ctx } = loaded;
  const failure = checkAccess(ctx, { permission: "data.export", write: false });
  if (failure) {
    const { status, body } = toErrorBody(failureToError(failure), ctx.meta.requestId);
    return Response.json(body, { status });
  }
  await ctx.services.repos.audit.append(ctx.actor, { action: "data.export", entity: "Tenant" });
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  void (async () => {
    try {
      const zip = new ZipWriter((chunk) => writer.write(chunk));
      await ctx.services.exports.write((name, content) => zip.add(name, content), {
        clientSlug: ctx.tenant.client.slug,
        schemaVersion: ctx.tenant.client.schemaVersion,
      });
      await zip.finish();
      await writer.close();
    } catch (err) {
      await writer.abort(err);
    }
  })();
  return new Response(stream.readable, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${ctx.tenant.client.slug}-export-${istDate()}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
