import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@/integrations/whatsapp/mock.provider";
import type { FetchLike } from "@/integrations/whatsapp/synqer.provider";
import { addDays, dateToDb, istDate } from "@/shared/dates";
import { WarningsRequiredError } from "@/shared/errors";
import { encryptPanelCredentials, panelProvider, resolveProvider } from "@/shared/whatsapp";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { defaultWhatsAppSettings, type WhatsAppSettings } from "./domain/types";

let t: TestTenant;
const CLIENT = "panel-test-client";
beforeAll(async () => {
  t = await createTestTenant("wap");
});
afterAll(async () => t?.drop());

/** Minimal fake panel: login + send, with a switchable send outcome. */
function fakePanel() {
  const state = { mode: "ok" as "ok" | "timeout" | "balance", sends: 0 };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetchImpl: FetchLike = async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/login")) return json(200, { success: true, userToken: "tok", refreshToken: "ref" });
    if (path.endsWith("/send/bulk")) {
      state.sends++;
      if (state.mode === "timeout") throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
      if (state.mode === "balance") return json(400, { success: false, message: "Insufficient WhatsApp balance" });
      const contacts = (JSON.parse(String(init.body)) as { contacts: string[] }).contacts;
      return json(200, { success: true, broadcastId: `bc-${state.sends}`, queued: contacts.length, unqueued: 0, pricePerMsg: 0.115, debited: 0.115 * contacts.length });
    }
    return json(404, {});
  };
  return { fetchImpl, state };
}

async function useSettings(change: Partial<WhatsAppSettings>) {
  const row = await t.c.repos.settings.get("whatsapp");
  const current = await t.c.whatsappSettings();
  await t.c.repos.settings.set("whatsapp", { ...defaultWhatsAppSettings, ...current, ...change }, t.actor.id, row?.version ?? 0);
}

async function enqueue(dedupe: string, phone = "+919811100001") {
  await t.c.uow.run((r) => t.c.messaging.enqueueTemplate(r, { branchId: t.branchId, kind: "reminder", toPhone: phone, patientId: null, template: "appointment_reminder", language: "en", variables: ["Clinic", "Dr A", "27 Dec 10:00"], dedupeKey: dedupe }));
}

describe("WhatsApp panel provider through the outbox", () => {
  it("is not usable until a login is saved, then builds the panel adapter", async () => {
    await useSettings({ provider: "panel", credentialsEncrypted: null });
    const r = await resolveProvider(CLIENT, t.c);
    expect(r).toMatchObject({ provider: null, reason: "PANEL_CREDENTIALS_MISSING" });
    await useSettings({ credentialsEncrypted: encryptPanelCredentials({ username: "c@example.test", password: "x" }) });
    const s = await t.c.whatsappSettings();
    expect(s.credentialsEncrypted).not.toContain("c@example.test");
    expect((await resolveProvider(CLIENT, t.c)).name).toBe("panel");
  });

  it("an unmapped message fails clearly; a mapped one is sent and its cost kept", async () => {
    const panel = fakePanel();
    await useSettings({ panelTemplates: {} });
    await enqueue("panel-unmapped");
    let p = panelProvider(CLIENT, await t.c.whatsappSettings(), { fetch: panel.fetchImpl, baseUrl: "https://panel.example.test" })!;
    let r = await t.c.messaging.relay(p);
    expect(r.failed).toBe(1);
    expect((await t.db.outboxMessage.findUnique({ where: { dedupeKey: "panel-unmapped" } }))?.lastErrorCode).toBe("TEMPLATE_NOT_MAPPED");

    await useSettings({ panelTemplates: { appointment_reminder: { en: { templateId: "111", name: "reminder", params: ["clinic", "doctor", "dateTime"] } } } });
    await enqueue("panel-ok");
    p = panelProvider(CLIENT, await t.c.whatsappSettings(), { fetch: panel.fetchImpl, baseUrl: "https://panel.example.test" })!;
    r = await t.c.messaging.relay(p);
    expect(r.sent).toBe(1);
    const row = await t.db.outboxMessage.findUnique({ where: { dedupeKey: "panel-ok" } });
    expect(row).toMatchObject({ status: "SENT", providerMessageId: "bc-1", costCentiPaise: 1150 });
    const spend = await t.c.repos.whatsapp.outboxSpend(new Date(Date.now() - 3_600_000), new Date(Date.now() + 3_600_000));
    expect(spend.costCentiPaise).toBe(1150);
  });

  it("an unclear send is failed, never resent automatically, and retry needs a reason", async () => {
    const panel = fakePanel();
    panel.state.mode = "timeout";
    await enqueue("panel-timeout", "+919811100002");
    const p = panelProvider(CLIENT, await t.c.whatsappSettings(), { fetch: panel.fetchImpl, baseUrl: "https://panel.example.test" })!;
    await t.c.messaging.relay(p);
    const row = await t.db.outboxMessage.findUnique({ where: { dedupeKey: "panel-timeout" } });
    expect(row).toMatchObject({ status: "FAILED", lastErrorCode: "SEND_UNCERTAIN" });
    panel.state.mode = "ok";
    await t.c.messaging.relay(p);
    expect(panel.state.sends).toBe(1);
    await expect(t.c.messaging.retry(t.actor, row!.id)).rejects.toBeInstanceOf(WarningsRequiredError);
    expect(await t.c.messaging.retry(t.actor, row!.id, [{ code: "MAYBE_ALREADY_SENT", reason: "checked panel report, not delivered" }])).toBe(true);
    await t.c.messaging.relay(p);
    expect((await t.db.outboxMessage.findUnique({ where: { id: row!.id } }))?.status).toBe("SENT");
  });

  it("low balance keeps the message waiting and raises the account banner", async () => {
    const panel = fakePanel();
    panel.state.mode = "balance";
    await enqueue("panel-balance", "+919811100003");
    const p = panelProvider(CLIENT, await t.c.whatsappSettings(), { fetch: panel.fetchImpl, baseUrl: "https://panel.example.test" })!;
    const r = await t.c.messaging.relay(p);
    expect(r.retried).toBe(1);
    expect((await t.db.outboxMessage.findUnique({ where: { dedupeKey: "panel-balance" } }))?.status).toBe("PENDING");
    expect((await t.c.messaging.accountProblem())?.code).toBe("INSUFFICIENT_BALANCE");
  });
});

describe("WhatsApp campaigns", () => {
  const store = { record: (p: string, d: "IN" | "OUT", b: Record<string, unknown>) => t.c.repos.whatsapp.recordTest(p, d, b) };
  const consent = (patientId: string, phone: string, granted: boolean) =>
    t.c.messaging.recordConsent(t.actor, { patientId, phone, kind: "MARKETING", granted, textVersion: "test-1", source: "test" });
  const phones = { yes: "+919822200001", yes2: "+919822200002", no: "+919822200003", stop: "+919822200004", none: "+919822200005", revoked: "+919822200006" };

  beforeAll(async () => {
    const yes = await makePatient(t, "Camp Yes", phones.yes);
    const yes2 = await makePatient(t, "Camp Yes Two", phones.yes2);
    const no = await makePatient(t, "Camp No", phones.no);
    const stop = await makePatient(t, "Camp Stop", phones.stop);
    await makePatient(t, "Camp None", phones.none);
    const revoked = await makePatient(t, "Camp Revoked", phones.revoked);
    await consent(yes.id, phones.yes, true);
    await consent(yes2.id, phones.yes2, true);
    await consent(no.id, phones.no, false);
    await consent(stop.id, phones.stop, true);
    await t.c.repos.whatsapp.optOut(phones.stop, "test");
    await consent(revoked.id, phones.revoked, true);
    // Only "Camp Yes" was seen recently.
    await t.db.encounter.create({ data: { branchId: t.branchId, patientId: yes.id, businessDate: dateToDb(addDays(istDate(), -10)), createdBy: t.actor.id } });
  });

  const template = () => new MockProvider(store, "s").listTemplates().then((l) => l.find((x) => x.id === "mock-health_camp-en")!);

  it("audience is only patients whose latest marketing consent is yes and who did not send STOP", async () => {
    expect(await t.c.campaigns.audienceCount(t.actor, 0, null)).toBe(3);
    expect(await t.c.campaigns.audienceCount(t.actor, 3, null)).toBe(1);
  });

  it("rejects login-code templates and wrong value counts", async () => {
    const auth = (await new MockProvider(store, "s").listTemplates()).find((x) => x.category === "AUTHENTICATION");
    await expect(t.c.campaigns.create(t.actor, { name: "x", templateId: auth!.id, bodyParams: ["a", "b"], lastVisitMonths: 0, branchId: null, scheduledAt: null }, auth)).rejects.toMatchObject({ code: "AUTH_TEMPLATE" });
    await expect(t.c.campaigns.create(t.actor, { name: "x", templateId: "mock-health_camp-en", bodyParams: ["only one"], lastVisitMonths: 0, branchId: null, scheduledAt: null }, await template())).rejects.toMatchObject({ code: "PARAMS" });
  });

  it("queues after confirmation, re-checks consent before sending and records totals", async () => {
    const c = await t.c.campaigns.create(t.actor, { name: "Health camp", templateId: "mock-health_camp-en", bodyParams: ["Setu Clinic", "Sunday 10 AM"], lastVisitMonths: 0, branchId: null, scheduledAt: null }, await template());
    await expect(t.c.campaigns.start(t.actor, c.id, c.version)).rejects.toBeInstanceOf(WarningsRequiredError);
    const started = await t.c.campaigns.start(t.actor, c.id, c.version, [{ code: "CAMPAIGN_CONFIRM", reason: "monthly camp notice" }]);
    expect(started.recipients).toBe(3);
    // Consent withdrawn after queueing: must be skipped at send time.
    const revoked = await t.db.patient.findFirst({ where: { phone: phones.revoked } });
    await consent(revoked!.id, phones.revoked, false);
    const r = await t.c.campaigns.processDue(new MockProvider(store, "s"));
    expect(r.sent).toBe(1);
    const { campaign, batches } = await t.c.campaigns.get(t.actor, c.id);
    expect(campaign).toMatchObject({ status: "DONE", recipientCount: 3, queuedCount: 2, skippedCount: 1 });
    expect(batches).toHaveLength(1);
    const got = await t.c.repos.whatsapp.testMessages(phones.yes, 10);
    expect(got.some((m) => String((m.body as { text?: string }).text).includes("Sunday 10 AM"))).toBe(true);
    expect((await t.c.repos.whatsapp.testMessages(phones.revoked, 10)).filter((m) => m.direction === "OUT")).toHaveLength(0);
    expect((await t.c.repos.whatsapp.testMessages(phones.stop, 10)).filter((m) => m.direction === "OUT")).toHaveLength(0);
  });

  it("an unclear batch waits for staff; scheduled campaigns wait for their time; cancel stops them", async () => {
    const tpl = await template();
    const c = await t.c.campaigns.create(t.actor, { name: "Unclear", templateId: tpl.id, bodyParams: ["A", "B"], lastVisitMonths: 0, branchId: null, scheduledAt: null }, tpl);
    await t.c.campaigns.start(t.actor, c.id, c.version, [{ code: "CAMPAIGN_CONFIRM", reason: "test unclear" }]);
    const flaky = { capabilities: () => ({ broadcast: true }), sendBroadcast: async () => ({ ok: false as const, retryable: false, uncertain: true, errorCode: "SEND_UNCERTAIN" }) };
    await t.c.campaigns.processDue(flaky as never);
    let { batches } = await t.c.campaigns.get(t.actor, c.id);
    expect(batches[0]).toMatchObject({ status: "UNCERTAIN", errorCode: "SEND_UNCERTAIN" });
    expect((await t.c.campaigns.processDue(new MockProvider(store, "s"))).sent).toBe(0);
    await expect(t.c.campaigns.retryBatch(t.actor, batches[0]!.id)).rejects.toBeInstanceOf(WarningsRequiredError);
    await t.c.campaigns.retryBatch(t.actor, batches[0]!.id, [{ code: "MAYBE_ALREADY_SENT", reason: "panel report shows nothing" }]);
    expect((await t.c.campaigns.processDue(new MockProvider(store, "s"))).sent).toBe(1);
    ({ batches } = await t.c.campaigns.get(t.actor, c.id));
    expect(batches[0]?.status).toBe("SENT");

    const later = await t.c.campaigns.create(t.actor, { name: "Later", templateId: tpl.id, bodyParams: ["A", "B"], lastVisitMonths: 0, branchId: null, scheduledAt: new Date(Date.now() + 86_400_000) }, tpl);
    await t.c.campaigns.start(t.actor, later.id, later.version, [{ code: "CAMPAIGN_CONFIRM", reason: "tomorrow" }]);
    expect((await t.c.campaigns.processDue(new MockProvider(store, "s"))).sent).toBe(0);
    await t.c.campaigns.cancel(t.actor, later.id);
    const after = await t.c.campaigns.get(t.actor, later.id);
    expect(after.campaign.status).toBe("CANCELLED");
    expect(after.batches.every((b) => b.status === "SKIPPED")).toBe(true);
  });
});
