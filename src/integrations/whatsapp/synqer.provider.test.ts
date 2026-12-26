import { describe, expect, it } from "vitest";
import { cleanParam, mappingProblems, panelSendPlan, type PanelTemplateMap } from "./panel-mapping";
import { countPlaceholders } from "./provider";
import { errorFor, rupeesToCentiPaise, SynqerProvider, type FetchLike } from "./synqer.provider";

/** A fake panel that follows the provider's guide. Never touches the network. */
function fakePanel(opts: { sendStatus?: number; sendBody?: Record<string, unknown>; sendThrows?: unknown; expireFirst?: boolean; refreshFails?: boolean; templatesPages?: unknown[][] } = {}) {
  const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  let tokenNo = 0;
  let valid = new Set<string>();
  let expired = !!opts.expireFirst;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init.method ?? "GET", headers, body });
    const path = new URL(url).pathname;
    if (path === "/user/api/v1/login") {
      if (body.username !== "clinic@example.test" || body.password !== "pw-test") return json(400, { success: false, message: "Invalid credentials" });
      const tk = `tok-${++tokenNo}`;
      valid = new Set([tk]);
      return json(200, { success: true, message: "Login successful", userToken: tk, refreshToken: `ref-${tokenNo}`, user: {} });
    }
    if (path === "/user/api/v1/refresh-token") {
      if (opts.refreshFails) return json(401, { success: false, message: "expired" });
      const tk = `tok-${++tokenNo}`;
      valid = new Set([tk]);
      return json(200, { success: true, userToken: tk, refreshToken: `ref-${tokenNo}` });
    }
    const token = headers.userToken;
    if (!token || !valid.has(token) || expired) {
      expired = false;
      valid.clear();
      return json(401, { success: false, message: "Invalid token" });
    }
    if (path === "/user/api/v1/whatsapp/templates") {
      const pages = opts.templatesPages ?? [[]];
      const after = new URL(url).searchParams.get("after");
      const idx = after ? Number(after) : 0;
      return json(200, { success: true, data: pages[idx] ?? [], paging: idx + 1 < pages.length ? { cursors: { after: String(idx + 1) } } : null });
    }
    if (path === "/user/api/v1/whatsapp/send/bulk") {
      if (opts.sendThrows) throw opts.sendThrows;
      return json(opts.sendStatus ?? 200, opts.sendBody ?? { success: true, broadcastId: "bc-1", campaignId: "c-1", queued: body.contacts.length, unqueued: 0, pricePerMsg: 0.25, debited: 0.25 * body.contacts.length });
    }
    return json(404, { success: false });
  };
  return { fetchImpl, calls };
}

const MAP: PanelTemplateMap = {
  appointment_reminder: { en: { templateId: "111", name: "appt_reminder", params: ["clinic", "doctor", "dateTime"] } },
  login_code: { en: { templateId: "222", name: "otp", params: ["code"] } },
};

function provider(fetchImpl: FetchLike, templates = MAP) {
  return new SynqerProvider({ baseUrl: "https://panel.example.test/", credentials: { username: "clinic@example.test", password: "pw-test" }, templates, clientId: "c1", fetch: fetchImpl, cache: new Map() });
}

const reminder = { to: "+919800000001", template: "appointment_reminder", language: "en" as const, variables: ["Setu Clinic", "Dr. Rao", "27 Dec, 10:30 AM"], idempotencyKey: "k1" };

describe("Synqer panel adapter", () => {
  it("logs in, sends with the raw userToken header and keeps the cost", async () => {
    const f = fakePanel();
    const res = await provider(f.fetchImpl).sendTemplate(reminder);
    expect(res).toEqual({ ok: true, providerMessageId: "bc-1", costCentiPaise: 2500 });
    const send = f.calls.find((c) => c.url.endsWith("/user/api/v1/whatsapp/send/bulk"))!;
    expect(send.url).toBe("https://panel.example.test/user/api/v1/whatsapp/send/bulk");
    expect(send.headers.userToken).toBe("tok-1");
    expect(send.headers.Authorization).toBeUndefined();
    expect(send.body).toEqual({ contacts: ["+919800000001"], templateId: "111", campaignName: "setu-appointment_reminder", params: { bodyParams: ["Setu Clinic", "Dr. Rao", "27 Dec, 10:30 AM"] } });
  });

  it("uses only the mapped values (login code template has just {{1}})", async () => {
    const f = fakePanel();
    await provider(f.fetchImpl).sendTemplate({ to: "+919800000001", template: "login_code", language: "hi", variables: ["Setu Clinic", "482913"], idempotencyKey: "k" });
    expect(f.calls.at(-1)!.body).toMatchObject({ templateId: "222", params: { bodyParams: ["482913"] } });
  });

  it("reuses the token and renews it once on 401", async () => {
    const f = fakePanel();
    const p = provider(f.fetchImpl);
    await p.sendTemplate(reminder);
    await p.sendTemplate(reminder);
    expect(f.calls.filter((c) => c.url.endsWith("/login"))).toHaveLength(1);
    const g = fakePanel({ expireFirst: true });
    const q = provider(g.fetchImpl);
    const r = await q.sendTemplate(reminder);
    expect(r.ok).toBe(true);
    expect(g.calls.map((c) => new URL(c.url).pathname)).toEqual(["/user/api/v1/login", "/user/api/v1/whatsapp/send/bulk", "/user/api/v1/refresh-token", "/user/api/v1/whatsapp/send/bulk"]);
  });

  it("falls back to a fresh login when refresh fails", async () => {
    const f = fakePanel({ expireFirst: true, refreshFails: true });
    const r = await provider(f.fetchImpl).sendTemplate(reminder);
    expect(r.ok).toBe(true);
    expect(f.calls.filter((c) => c.url.endsWith("/login"))).toHaveLength(2);
  });

  it("a wrong login is retryable and nothing is sent", async () => {
    const f = fakePanel();
    const p = new SynqerProvider({ baseUrl: "https://panel.example.test", credentials: { username: "clinic@example.test", password: "wrong" }, templates: MAP, clientId: "c1", fetch: f.fetchImpl, cache: new Map() });
    expect(await p.sendTemplate(reminder)).toEqual({ ok: false, retryable: true, errorCode: "PANEL_LOGIN_FAILED", uncertain: false });
    expect(f.calls.some((c) => c.url.endsWith("/send/bulk"))).toBe(false);
  });

  it("a timeout while sending is uncertain and never retried automatically", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const r = await provider(fakePanel({ sendThrows: timeout }).fetchImpl).sendTemplate(reminder);
    expect(r).toEqual({ ok: false, retryable: false, errorCode: "SEND_UNCERTAIN", uncertain: true });
  });

  it("a refused connection proves nothing was sent, so it is retried", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    const r = await provider(fakePanel({ sendThrows: refused }).fetchImpl).sendTemplate(reminder);
    expect(r).toEqual({ ok: false, retryable: true, errorCode: "PANEL_UNREACHABLE", uncertain: false });
  });

  it("maps the guide's error codes", async () => {
    const send = async (status: number, message: string) => provider(fakePanel({ sendStatus: status, sendBody: { success: false, message } }).fetchImpl).sendTemplate(reminder);
    expect(await send(400, "Insufficient WhatsApp balance")).toMatchObject({ errorCode: "INSUFFICIENT_BALANCE", retryable: true });
    expect(await send(400, "Invalid phone number")).toMatchObject({ errorCode: "INVALID_NUMBER", retryable: false });
    expect(await send(403, "Plan expired")).toMatchObject({ errorCode: "PANEL_ACCOUNT_INACTIVE", retryable: true });
    expect(await send(502, "No messages were queued")).toMatchObject({ errorCode: "PANEL_NOT_QUEUED", retryable: true });
    expect(await send(500, "upstream")).toMatchObject({ errorCode: "SEND_UNCERTAIN", retryable: false, uncertain: true });
    expect(errorFor(400, { message: "Sender not configured" }).code).toBe("PANEL_SENDER_NOT_CONFIGURED");
  });

  it("success with nothing queued is a final failure", async () => {
    const r = await provider(fakePanel({ sendBody: { success: true, broadcastId: "b", queued: 0, unqueued: 1, debited: 0 } }).fetchImpl).sendTemplate(reminder);
    expect(r).toEqual({ ok: false, retryable: false, errorCode: "NOT_QUEUED" });
  });

  it("refuses unmapped messages, free text and documents without calling the panel", async () => {
    const f = fakePanel();
    const p = provider(f.fetchImpl);
    expect(await p.sendTemplate({ ...reminder, template: "bill_ready", variables: ["a", "b", "c"] })).toMatchObject({ ok: false, errorCode: "TEMPLATE_NOT_MAPPED" });
    expect(await p.sendText({ to: "+919800000001", text: "hi", idempotencyKey: "x" })).toMatchObject({ errorCode: "TEXT_NOT_SUPPORTED" });
    expect(await p.sendDocument({ to: "+919800000001", url: "u", fileName: "f", idempotencyKey: "x" })).toMatchObject({ errorCode: "DOCUMENT_NOT_SUPPORTED" });
    expect(f.calls).toHaveLength(0);
    expect(p.capabilities()).toMatchObject({ inbound: false, buttons: false, idempotentSend: false, broadcast: true });
    expect(await p.verifyWebhook()).toBe(false);
  });

  it("lists approved templates across pages and reads placeholders", async () => {
    const f = fakePanel({
      templatesPages: [
        [{ id: 1945298713024562, name: "order_update", status: "APPROVED", category: "UTILITY", language: "en_US", components: [{ type: "BODY", text: "Hello {{1}}, your order {{2}} is confirmed. {{1}}" }] }],
        [
          { id: "9", name: "pending_one", status: "PENDING", components: [] },
          { id: "10", name: "offers", status: "APPROVED", category: "MARKETING", language: "en", components: [{ type: "BODY", text: "{{1}}" }, { type: "CAROUSEL", cards: [] }] },
        ],
      ],
    });
    const list = await provider(f.fetchImpl).listTemplates();
    expect(list.map((t) => [t.id, t.placeholders, t.hasCards])).toEqual([["1945298713024562", 2, false], ["10", 1, true]]);
    expect(f.calls.filter((c) => c.url.includes("/templates")).map((c) => new URL(c.url).search)).toEqual(["?limit=100", "?limit=100&after=1"]);
  });

  it("broadcast dedupes numbers and reports queued, unqueued and cost", async () => {
    const f = fakePanel({ sendBody: { success: true, broadcastId: "bc-9", queued: 2, unqueued: 1, debited: "0.50" } });
    const r = await provider(f.fetchImpl).sendBroadcast({ contacts: ["+919800000001", "+919800000002", "+919800000001", "+919800000003"], templateId: "10", bodyParams: ["Camp\non Sunday"], label: "setu-campaign-x" });
    expect(r).toEqual({ ok: true, providerRef: "bc-9", queued: 2, unqueued: 1, costCentiPaise: 5000 });
    expect(f.calls.at(-1)!.body).toMatchObject({ contacts: ["+919800000001", "+919800000002", "+919800000003"], params: { bodyParams: ["Camp on Sunday"] } });
  });
});

describe("panel template mapping", () => {
  it("counts placeholders and cleans values", () => {
    expect(countPlaceholders("Hi {{1}}, {{ 2 }} and {{1}}")).toBe(2);
    expect(cleanParam("  a\n\tb    c ")).toBe("a b c");
    expect(rupeesToCentiPaise(0.115)).toBe(1150);
    expect(rupeesToCentiPaise("x")).toBeNull();
  });

  it("falls back to the other language and checks values", () => {
    expect(panelSendPlan(MAP, "appointment_reminder", "hi", ["A", "B", "C"])).toEqual({ ok: true, templateId: "111", bodyParams: ["A", "B", "C"] });
    expect(panelSendPlan(MAP, "appointment_reminder", "en", ["A", " ", "C"])).toEqual({ ok: false, errorCode: "TEMPLATE_VARIABLES_MISSING" });
    expect(panelSendPlan({}, "appointment_reminder", "en", ["A", "B", "C"])).toEqual({ ok: false, errorCode: "TEMPLATE_NOT_MAPPED" });
  });

  it("rejects a mapping whose values do not match the panel template", () => {
    const tpl = { id: "1", name: "x", language: "en", category: "UTILITY", body: "{{1}} {{2}}", placeholders: 2, hasCards: false };
    expect(mappingProblems("bill_ready", { templateId: "1", name: "x", params: ["clinic", "amount"] }, tpl)).toEqual([]);
    expect(mappingProblems("bill_ready", { templateId: "1", name: "x", params: ["clinic"] }, tpl)).toEqual(["v.whatsapp.paramCount"]);
    expect(mappingProblems("bill_ready", { templateId: "1", name: "x", params: ["clinic", "doctor"] }, tpl)).toEqual(["v.whatsapp.paramUnknown"]);
    expect(mappingProblems("bill_ready", { templateId: "1", name: "x", params: [] }, undefined)).toContain("v.whatsapp.panelTemplateMissing");
  });
});
