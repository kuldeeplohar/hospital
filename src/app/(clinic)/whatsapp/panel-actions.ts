"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { mappingProblems, panelMappingSchema, type PanelTemplateMap } from "@/integrations/whatsapp/panel-mapping";
import type { ProviderTemplate, WhatsAppProvider } from "@/integrations/whatsapp/provider";
import { PanelError, SynqerProvider } from "@/integrations/whatsapp/synqer.provider";
import { TEMPLATES, type TemplateKey } from "@/integrations/whatsapp/templates";
import { maskLogin, type WhatsAppSettings } from "@/modules/whatsapp/domain/types";
import { LAST_VISIT_OPTIONS } from "@/modules/whatsapp/services/campaign.service";
import { clinicAction } from "@/shared/action";
import type { ClinicContext } from "@/shared/auth/context";
import { formatDate, formatIstDateTime, istDate, istToUtc, hhmmToMinutes, type IsoDate } from "@/shared/dates";
import { env } from "@/shared/env";
import { BlockedError } from "@/shared/errors";
import { f } from "@/shared/validation/fields";
import { encryptPanelCredentials, panelBaseUrl, resolveProvider } from "@/shared/whatsapp";

const PANEL_ERRORS: Record<string, string> = {
  PANEL_LOGIN_FAILED: "v.whatsapp.panelLoginFailed",
  PANEL_ACCOUNT_INACTIVE: "v.whatsapp.panelInactive",
  PANEL_AUTH_FAILED: "v.whatsapp.panelLoginFailed",
  PANEL_UNREACHABLE: "v.whatsapp.panelUnreachable",
  PANEL_TIMEOUT: "v.whatsapp.panelUnreachable",
  PANEL_UNAVAILABLE: "v.whatsapp.panelUnreachable",
  PANEL_BAD_RESPONSE: "v.whatsapp.panelUnreachable",
};

function panelFailure(err: unknown): never {
  if (err instanceof PanelError) throw new BlockedError(err.code, PANEL_ERRORS[err.code] ?? "v.whatsapp.panelUnreachable");
  if (err instanceof BlockedError) throw err;
  throw new BlockedError("PANEL_UNREACHABLE", "v.whatsapp.panelUnreachable");
}

async function provider(ctx: ClinicContext): Promise<WhatsAppProvider> {
  const r = await resolveProvider(ctx.tenant.client.id, ctx.services);
  if (!r.provider) throw new BlockedError(r.reason, `wa.reasons.${r.reason}`);
  return r.provider;
}

async function templatesOf(ctx: ClinicContext): Promise<ProviderTemplate[]> {
  const p = await provider(ctx);
  if (!p.listTemplates) throw new BlockedError("NO_TEMPLATE_LIST", "v.whatsapp.noTemplateList");
  try {
    return await p.listTemplates();
  } catch (err) {
    panelFailure(err);
  }
}

async function saveSettings(ctx: ClinicContext, change: (s: WhatsAppSettings) => WhatsAppSettings, action: string, after: Record<string, unknown>) {
  const row = await ctx.services.repos.settings.get("whatsapp");
  const current = await ctx.services.whatsappSettings();
  const value = change(current);
  await ctx.services.uow.run(async (r) => {
    await r.settings.set("whatsapp", value, ctx.actor.id, row?.version ?? 0);
    await r.audit.append(ctx.actor, { action, entity: "Setting", entityId: "whatsapp", after });
  });
  revalidatePath("/whatsapp");
}

/** Checks the login against the panel first; only a working login is saved (encrypted). */
export const savePanelLoginAction = clinicAction(
  "whatsapp.panel.login",
  { permission: "whatsapp.manage", schema: z.strictObject({ username: f.email(), password: z.string().min(1, "v.required").max(200, "v.tooLong") }) },
  async (input, ctx) => {
    const current = await ctx.services.whatsappSettings();
    const probe = new SynqerProvider({ baseUrl: panelBaseUrl(), credentials: input, templates: current.panelTemplates, clientId: ctx.tenant.client.id, cache: new Map() });
    let templates: number;
    try {
      templates = (await probe.testConnection()).templates;
    } catch (err) {
      panelFailure(err);
    }
    const hint = maskLogin(input.username);
    await saveSettings(ctx, (s) => ({ ...s, provider: "panel", credentialsEncrypted: encryptPanelCredentials(input), credentialsLast4: null, credentialsHint: hint }), "whatsapp.panel.login", { login: hint });
    return { templates };
  },
);

export const clearPanelLoginAction = clinicAction("whatsapp.panel.logout", { permission: "whatsapp.manage", schema: z.strictObject({}) }, async (_i, ctx) => {
  await saveSettings(ctx, (s) => ({ ...s, credentialsEncrypted: null, credentialsLast4: null, credentialsHint: null }), "whatsapp.panel.logout", {});
  return { ok: true };
});

export const testPanelAction = clinicAction("whatsapp.panel.test", { permission: "whatsapp.manage", schema: z.strictObject({}), write: false }, async (_i, ctx) => {
  return { templates: (await templatesOf(ctx)).length };
});

/** Approved templates from the provider (for mapping and campaigns). */
export const panelTemplatesAction = clinicAction("whatsapp.panel.templates", { permission: "whatsapp.manage", schema: z.strictObject({}), write: false }, async (_i, ctx) => {
  return templatesOf(ctx);
});

const keySchema = z.enum(Object.keys(TEMPLATES) as [TemplateKey, ...TemplateKey[]]);

/** Links one of our messages to an approved panel template; checked against the panel's live copy. */
export const savePanelMappingAction = clinicAction(
  "whatsapp.panel.mapping",
  { permission: "whatsapp.manage", schema: z.strictObject({ key: keySchema, language: z.enum(["en", "hi"]), mapping: panelMappingSchema.omit({ name: true }).nullable() }) },
  async (input, ctx) => {
    let name = "";
    if (input.mapping) {
      const list = await templatesOf(ctx);
      const tpl = list.find((t) => t.id === input.mapping!.templateId);
      const problems = mappingProblems(input.key, { ...input.mapping, name: tpl?.name ?? "" }, tpl);
      if (problems.length) throw new BlockedError("MAPPING_INVALID", problems[0]!, "mapping");
      name = tpl!.name;
    }
    await saveSettings(
      ctx,
      (s) => {
        const map: PanelTemplateMap = { ...s.panelTemplates };
        const entry = { ...(map[input.key] ?? {}) };
        if (input.mapping) entry[input.language] = { ...input.mapping, name };
        else delete entry[input.language];
        if (entry.en || entry.hi) map[input.key] = entry;
        else delete map[input.key];
        return { ...s, panelTemplates: map };
      },
      "whatsapp.panel.mapping",
      { key: input.key, language: input.language, templateId: input.mapping?.templateId ?? null },
    );
    return { ok: true };
  },
);

/** Sample values for a test message (never patient data). */
function sampleVariables(key: TemplateKey, clinic: string): string[] {
  const today = istDate();
  const sample: Record<string, string> = {
    clinic, doctor: "Dr. Test", dateTime: formatIstDateTime(new Date()), date: formatDate(today), reference: "TEST-1",
    amount: "₹1.00", link: env().APP_URL, code: "123456",
  };
  return TEMPLATES[key].variables.map((v) => sample[v] ?? "TEST");
}

/** Sends one mapped message with sample values to a staff number. Real message, real charge. */
export const panelTestSendAction = clinicAction(
  "whatsapp.panel.test-send",
  { permission: "whatsapp.manage", schema: z.strictObject({ key: keySchema, language: z.enum(["en", "hi"]), phone: f.mobile() }) },
  async (input, ctx) => {
    const p = await provider(ctx);
    const profile = await ctx.services.settings.get("clinic.profile");
    const res = await p.sendTemplate({ to: input.phone, template: input.key, language: input.language, variables: sampleVariables(input.key, profile.displayName || ctx.tenant.client.name), idempotencyKey: `test:${crypto.randomUUID()}` });
    await ctx.services.repos.audit.append(ctx.actor, { action: "whatsapp.panel.test-send", entity: "Setting", entityId: "whatsapp", after: { key: input.key, ok: res.ok, code: res.ok ? null : res.errorCode } });
    if (!res.ok) throw new BlockedError(res.errorCode, res.uncertain ? "v.whatsapp.testUncertain" : "v.whatsapp.testFailed", undefined, { code: res.errorCode });
    return { ok: true, ref: res.providerMessageId };
  },
);

// ---------- campaigns ----------

const monthsSchema = z.coerce.number().int().refine((n) => (LAST_VISIT_OPTIONS as readonly number[]).includes(n), "v.whatsapp.audience");

export const campaignAudienceAction = clinicAction(
  "whatsapp.campaign.audience",
  { permission: "whatsapp.manage", schema: z.strictObject({ lastVisitMonths: monthsSchema, branchId: f.optionalUuid() }), write: false },
  async (input, ctx) => ({ count: await ctx.services.campaigns.audienceCount(ctx.actor, input.lastVisitMonths, input.branchId ?? null) }),
);

export const createCampaignAction = clinicAction(
  "whatsapp.campaign.create",
  {
    permission: "whatsapp.manage",
    schema: z.strictObject({
      name: f.text(80),
      templateId: z.string().trim().min(1, "v.required").max(64),
      bodyParams: z.array(z.string().trim().min(1, "v.required").max(200, "v.tooLong")).max(10),
      lastVisitMonths: monthsSchema,
      branchId: f.optionalUuid(),
      scheduleDate: f.optionalIsoDate(),
      scheduleTime: z.union([f.timeHHMM(), z.literal("")]).optional(),
    }),
  },
  async (input, ctx) => {
    const list = await templatesOf(ctx);
    const tpl = list.find((t) => t.id === input.templateId);
    const scheduledAt = input.scheduleDate ? istToUtc(input.scheduleDate as IsoDate, hhmmToMinutes(input.scheduleTime || "10:00")) : null;
    if (scheduledAt && scheduledAt.getTime() < Date.now()) throw new BlockedError("SCHEDULE_PAST", "v.whatsapp.schedulePast", "scheduleDate");
    const c = await ctx.services.campaigns.create(ctx.actor, { name: input.name, templateId: input.templateId, bodyParams: input.bodyParams, lastVisitMonths: input.lastVisitMonths, branchId: input.branchId ?? null, scheduledAt }, tpl);
    revalidatePath("/whatsapp/campaigns");
    return { id: c.id };
  },
);

export const startCampaignAction = clinicAction(
  "whatsapp.campaign.start",
  { permission: "whatsapp.manage", schema: z.strictObject({ id: f.uuid(), version: z.number().int().min(0), acknowledged: f.acknowledgedWarnings() }) },
  async (input, ctx) => {
    const price = await ctx.services.campaigns.lastUnitPrice();
    const r = await ctx.services.campaigns.start(ctx.actor, input.id, input.version, input.acknowledged, price);
    revalidatePath("/whatsapp/campaigns");
    return r;
  },
);

export const cancelCampaignAction = clinicAction("whatsapp.campaign.cancel", { permission: "whatsapp.manage", schema: z.strictObject({ id: f.uuid() }) }, async (input, ctx) => {
  await ctx.services.campaigns.cancel(ctx.actor, input.id);
  revalidatePath("/whatsapp/campaigns");
  return { ok: true };
});

export const retryBatchAction = clinicAction(
  "whatsapp.campaign.retry",
  { permission: "whatsapp.manage", schema: z.strictObject({ id: f.uuid(), acknowledged: f.acknowledgedWarnings() }) },
  async (input, ctx) => {
    await ctx.services.campaigns.retryBatch(ctx.actor, input.id, input.acknowledged);
    revalidatePath("/whatsapp/campaigns");
    return { ok: true };
  },
);

/** Sends a draft campaign to one staff number to check how it looks. Real message, real charge. */
export const campaignTestSendAction = clinicAction(
  "whatsapp.campaign.test-send",
  { permission: "whatsapp.manage", schema: z.strictObject({ id: f.uuid(), phone: f.mobile() }) },
  async (input, ctx) => {
    const { campaign } = await ctx.services.campaigns.get(ctx.actor, input.id);
    const p = await provider(ctx);
    if (!p.sendBroadcast) throw new BlockedError("NO_BROADCAST", "v.whatsapp.noTemplateList");
    const res = await p.sendBroadcast({ contacts: [input.phone], templateId: campaign.providerTemplateId, bodyParams: campaign.bodyParams, label: `setu-test-${campaign.id.slice(0, 8)}` });
    await ctx.services.repos.audit.append(ctx.actor, { action: "whatsapp.campaign.test-send", entity: "WhatsAppCampaign", entityId: campaign.id, after: { ok: res.ok, code: res.ok ? null : res.errorCode } });
    if (!res.ok) throw new BlockedError(res.errorCode, res.uncertain ? "v.whatsapp.testUncertain" : "v.whatsapp.testFailed", undefined, { code: res.errorCode });
    if (res.queued < 1) throw new BlockedError("NOT_QUEUED", "v.whatsapp.testFailed", undefined, { code: "NOT_QUEUED" });
    return { ok: true };
  },
);
