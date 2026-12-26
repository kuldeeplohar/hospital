"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MockProvider } from "@/integrations/whatsapp/mock.provider";
import { systemActor } from "@/modules/core/domain/types";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { whatsappSettingsSchema } from "@/modules/whatsapp/domain/types";
import { clinicAction } from "@/shared/action";
import { randomToken } from "@/shared/crypto";
import { controlDb } from "@/shared/db/control";
import { BlockedError } from "@/shared/errors";
import { f } from "@/shared/validation/fields";
import { resolveProvider } from "@/shared/whatsapp";

/** Mock phone: the message goes through the same signed-webhook, processing and outbox path as a real one. */
export const sendTestMessageAction = clinicAction(
  "whatsapp.test.send",
  { permission: "whatsapp.manage", schema: z.strictObject({ phone: f.mobile(), text: z.string().max(1000), optionId: z.string().max(100).optional() }) },
  async (input, ctx) => {
    const s = ctx.services;
    const resolved = await resolveProvider(ctx.tenant.client.id, s);
    if (!(resolved.provider instanceof MockProvider)) throw new BlockedError("NOT_MOCK", "v.whatsapp.notMock");
    const mock = resolved.provider;
    await s.repos.whatsapp.recordTest(input.phone, "IN", { text: input.text, optionId: input.optionId ?? null });
    const outcome = await s.inbound.receive(mock, mock.buildInbound(input.phone, input.text || input.optionId || "", crypto.randomUUID(), input.optionId));
    if (!outcome.ok) throw new BlockedError("WEBHOOK_REJECTED", "v.whatsapp.rejected", undefined, { reason: outcome.reason });
    const actor = systemActor("whatsapp", ctx.actor.branchId, ctx.meta.requestId);
    for (const id of outcome.inboundIds) await s.inbound.process(actor, id);
    const relay = await s.messaging.relay(mock);
    return { relay };
  },
);

export const clearTestAction = clinicAction("whatsapp.test.clear", { permission: "whatsapp.manage", schema: z.strictObject({ phone: f.mobile() }) }, async (input, ctx) => {
  await ctx.services.repos.whatsapp.clearTest(input.phone);
  return { ok: true };
});

export const testMessagesAction = clinicAction("whatsapp.test.list", { permission: "whatsapp.manage", schema: z.strictObject({ phone: f.mobile() }), write: false }, async (input, ctx) => {
  const rows = await ctx.services.repos.whatsapp.testMessages(input.phone, 200);
  return rows.map((r) => ({ id: r.id, direction: r.direction, body: r.body, at: r.createdAt.toISOString() }));
});

export const retryOutboxAction = clinicAction("whatsapp.retry", { permission: "whatsapp.manage", schema: z.strictObject({ id: f.uuid(), acknowledged: f.acknowledgedWarnings() }) }, async (input, ctx) => {
  await ctx.services.messaging.retry(ctx.actor, input.id, input.acknowledged);
  revalidatePath("/whatsapp");
  return { ok: true };
});

export const relayNowAction = clinicAction("whatsapp.relay", { permission: "whatsapp.manage", schema: z.strictObject({}) }, async (_input, ctx) => {
  const resolved = await resolveProvider(ctx.tenant.client.id, ctx.services);
  const r = await ctx.services.messaging.relay(resolved.provider);
  revalidatePath("/whatsapp");
  return r;
});

export const staffReplyAction = clinicAction("whatsapp.reply", { permission: "whatsapp.takeover", schema: z.strictObject({ phone: f.e164(), text: f.text(1000) }) }, async (input, ctx) => {
  await ctx.services.messaging.staffReply(ctx.actor, input.phone, input.text);
  revalidatePath("/whatsapp");
  return { ok: true };
});

export const endTakeoverAction = clinicAction("whatsapp.takeover.end", { permission: "whatsapp.takeover", schema: z.strictObject({ phone: f.e164() }) }, async (input, ctx) => {
  await ctx.services.inbound.endTakeover(ctx.actor, input.phone);
  revalidatePath("/whatsapp");
  return { ok: true };
});

const settingsInput = whatsappSettingsSchema.omit({ credentialsEncrypted: true, credentialsLast4: true, credentialsHint: true, panelTemplates: true }).extend({ version: z.number().int().min(0) });
export const saveWhatsAppSettingsAction = clinicAction("whatsapp.settings", { permission: "whatsapp.manage", schema: settingsInput }, async (input, ctx) => {
  const { version, ...rest } = input;
  const current = await ctx.services.whatsappSettings();
  const value = { ...rest, credentialsEncrypted: current.credentialsEncrypted, credentialsLast4: current.credentialsLast4, credentialsHint: current.credentialsHint, panelTemplates: current.panelTemplates };
  await ctx.services.uow.run(async (r) => {
    await r.settings.set("whatsapp", value, ctx.actor.id, version);
    await r.audit.append(ctx.actor, { action: "whatsapp.settings", entity: "Setting", entityId: "whatsapp", before: { ...current, credentialsEncrypted: undefined }, after: { ...value, credentialsEncrypted: undefined } });
  });
  revalidatePath("/whatsapp");
  return { ok: true };
});

/** A new long random webhook key; the old one stops working at once. */
export const rotateWebhookAction = clinicAction("whatsapp.webhook.rotate", { permission: "whatsapp.manage", schema: z.strictObject({}) }, async (_input, ctx) => {
  const repos = createControlRepositories(controlDb());
  await repos.webhooks.revokeForClient(ctx.tenant.client.id);
  await repos.webhooks.create(ctx.tenant.client.id, "whatsapp", randomToken(32));
  await ctx.services.repos.audit.append(ctx.actor, { action: "whatsapp.webhook.rotate", entity: "Setting", entityId: "whatsapp" });
  revalidatePath("/whatsapp");
  return { ok: true };
});
