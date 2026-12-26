import { sha256 } from "@/shared/crypto";
import { cleanParam, panelSendPlan, type PanelTemplateMap } from "./panel-mapping";
import {
  countPlaceholders,
  type BroadcastInput,
  type BroadcastResult,
  type InboundEvent,
  type ProviderCapabilities,
  type ProviderTemplate,
  type SendDocumentInput,
  type SendOptionsInput,
  type SendResult,
  type SendTemplateInput,
  type SendTextInput,
  type WhatsAppProvider,
} from "./provider";

/**
 * Adapter for the white-label WhatsApp panel (Synqer API, from the provider's
 * own guide and Postman collection):
 *   POST /user/api/v1/login              {username, password} -> {success, userToken, refreshToken}
 *   POST /user/api/v1/refresh-token      {refreshToken}       -> new userToken and refreshToken
 *   GET  /user/api/v1/whatsapp/templates?limit=&after=        -> {success, data[], paging}
 *   POST /user/api/v1/whatsapp/send/bulk {contacts, templateId, campaignName, params{bodyParams}}
 * The raw token goes in the `userToken` header (no "Bearer").
 *
 * What it cannot do, so the app adapts: no free text, buttons, documents or
 * incoming messages (the WhatsApp bot and staff replies stay off), and no
 * idempotency key. A send whose result is unknown (timeout, 5xx) is never
 * resent automatically: it is failed as SEND_UNCERTAIN for staff to check in
 * the panel's report first. Errors that prove nothing was queued are retried.
 *
 * Nothing here logs tokens, passwords, numbers or message values.
 */
export interface PanelCredentials {
  username: string;
  password: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
interface Tokens {
  userToken: string;
  refreshToken: string | null;
}

/** Process-wide token cache, keyed by client and a hash of the credentials (a new password starts fresh). */
const tokenCache = new Map<string, Tokens>();

export class PanelError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
    readonly uncertain = false,
  ) {
    super(code);
    this.name = "PanelError";
  }
}

type HttpResult = { status: number; json: Record<string, unknown> | null };

/** Connection errors that prove the request never reached the server. */
const NOT_SENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "ERR_INVALID_URL"]);

export function rupeesToCentiPaise(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10_000);
}

export class SynqerProvider implements WhatsAppProvider {
  private readonly fetchImpl: FetchLike;
  private readonly cacheKey: string;
  private readonly timeoutMs: number;
  private readonly cache: Map<string, Tokens>;

  constructor(
    private readonly o: {
      baseUrl: string;
      credentials: PanelCredentials;
      templates: PanelTemplateMap;
      clientId: string;
      fetch?: FetchLike;
      timeoutMs?: number;
      cache?: Map<string, Tokens>;
    },
  ) {
    this.fetchImpl = o.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = o.timeoutMs ?? 20_000;
    this.cache = o.cache ?? tokenCache;
    this.cacheKey = `${o.clientId}:${sha256(`${o.credentials.username}\n${o.credentials.password}`).slice(0, 16)}`;
  }

  capabilities(): ProviderCapabilities {
    return {
      buttons: false, inbound: false, documents: false, templates: true, webhookSignature: false,
      idempotentSend: false, broadcast: true, maxDocumentBytes: 0, maxTextLength: 1000, maxOptions: 0,
    };
  }

  // ---------- HTTP ----------

  private url(path: string) {
    return `${this.o.baseUrl.replace(/\/+$/, "")}${path}`;
  }

  private async http(method: "GET" | "POST", path: string, body: unknown, token: string | null): Promise<HttpResult> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.userToken = token;
    let res: Response;
    try {
      res = await this.fetchImpl(this.url(path), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs), redirect: "error", cache: "no-store",
      });
    } catch (err) {
      const code = (err as { cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
      if (code && NOT_SENT_CODES.has(code)) throw new PanelError("PANEL_UNREACHABLE", true);
      // Timeout or a dropped connection: the request may have arrived.
      throw new PanelError("PANEL_TIMEOUT", true, true);
    }
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = await res.json();
      json = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  private saveTokens(json: Record<string, unknown> | null): Tokens | null {
    if (!json || json.success !== true || typeof json.userToken !== "string" || !json.userToken) return null;
    const t = { userToken: json.userToken, refreshToken: typeof json.refreshToken === "string" && json.refreshToken ? json.refreshToken : null };
    this.cache.set(this.cacheKey, t);
    return t;
  }

  private async login(): Promise<Tokens> {
    let r: HttpResult;
    try {
      r = await this.http("POST", "/user/api/v1/login", { username: this.o.credentials.username, password: this.o.credentials.password }, null);
    } catch (e) {
      // Login sends nothing to patients, so an unclear result is safe to retry.
      throw e instanceof PanelError ? new PanelError(e.code, true) : e;
    }
    if (r.status === 200) {
      const t = this.saveTokens(r.json);
      if (t) return t;
      throw new PanelError("PANEL_BAD_RESPONSE", true);
    }
    if (r.status === 400 || r.status === 401 || r.status === 404) throw new PanelError("PANEL_LOGIN_FAILED", true);
    if (r.status === 403) throw new PanelError("PANEL_ACCOUNT_INACTIVE", true);
    throw new PanelError("PANEL_UNAVAILABLE", true);
  }

  private async refresh(current: Tokens | undefined): Promise<Tokens> {
    if (current?.refreshToken) {
      try {
        const r = await this.http("POST", "/user/api/v1/refresh-token", { refreshToken: current.refreshToken }, null);
        if (r.status === 200) {
          const t = this.saveTokens(r.json);
          if (t) return t;
        }
      } catch {
        // fall through to a full login
      }
    }
    this.cache.delete(this.cacheKey);
    return this.login();
  }

  /** Authenticated call; on 401 renews the token once (a 401 means the request was not processed). */
  private async authed(method: "GET" | "POST", path: string, body?: unknown): Promise<HttpResult> {
    let tokens = this.cache.get(this.cacheKey) ?? (await this.login());
    let r = await this.http(method, path, body, tokens.userToken);
    if (r.status === 401) {
      tokens = await this.refresh(tokens);
      r = await this.http(method, path, body, tokens.userToken);
      if (r.status === 401) {
        this.cache.delete(this.cacheKey);
        throw new PanelError("PANEL_AUTH_FAILED", true);
      }
    }
    return r;
  }

  // ---------- templates ----------

  async listTemplates(): Promise<ProviderTemplate[]> {
    const out: ProviderTemplate[] = [];
    let after: string | null = null;
    for (let page = 0; page < 20; page++) {
      const q: string = `?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`;
      const r = await this.authed("GET", `/user/api/v1/whatsapp/templates${q}`);
      if (r.status !== 200 || r.json?.success !== true || !Array.isArray(r.json.data)) throw new PanelError(errorFor(r.status, r.json).code, true);
      for (const raw of r.json.data) {
        const t = parseTemplate(raw);
        if (t) out.push(t);
      }
      const paging = r.json.paging as { cursors?: { after?: unknown } ; next?: unknown } | null | undefined;
      const next = typeof paging?.cursors?.after === "string" && paging.cursors.after ? paging.cursors.after : null;
      if (!next || next === after || r.json.data.length === 0) break;
      after = next;
    }
    return out;
  }

  /** Checks the login and returns the approved template count (settings screen "Test connection"). */
  async testConnection(): Promise<{ templates: number }> {
    const list = await this.listTemplates();
    return { templates: list.length };
  }

  // ---------- sending ----------

  private async sendBulk(contacts: string[], templateId: string, bodyParams: string[], label: string): Promise<BroadcastResult> {
    const unique = [...new Set(contacts)];
    const body = { contacts: unique, templateId, campaignName: label.slice(0, 80), params: bodyParams.length ? { bodyParams: bodyParams.map(cleanParam) } : {} };
    let r: HttpResult;
    try {
      r = await this.authed("POST", "/user/api/v1/whatsapp/send/bulk", body);
    } catch (e) {
      if (e instanceof PanelError) return { ok: false, retryable: e.retryable && !e.uncertain, uncertain: e.uncertain, errorCode: e.uncertain ? "SEND_UNCERTAIN" : e.code };
      return { ok: false, retryable: false, uncertain: true, errorCode: "SEND_UNCERTAIN" };
    }
    if (r.status === 200 && r.json?.success === true) {
      const queued = toCount(r.json.queued);
      const unqueued = toCount(r.json.unqueued);
      if (queued === null) return { ok: false, retryable: false, uncertain: true, errorCode: "SEND_UNCERTAIN" };
      const ref = typeof r.json.broadcastId === "string" && r.json.broadcastId ? r.json.broadcastId : typeof r.json.campaignId === "string" ? r.json.campaignId : "panel";
      return { ok: true, providerRef: ref.slice(0, 200), queued, unqueued: unqueued ?? Math.max(0, unique.length - queued), costCentiPaise: rupeesToCentiPaise(r.json.debited) };
    }
    const e = errorFor(r.status, r.json);
    return { ok: false, retryable: e.retryable, uncertain: e.uncertain, errorCode: e.code };
  }

  async sendTemplate(i: SendTemplateInput): Promise<SendResult> {
    const plan = panelSendPlan(this.o.templates, i.template, i.language, i.variables);
    if (!plan.ok) return { ok: false, retryable: false, errorCode: plan.errorCode };
    const r = await this.sendBulk([i.to], plan.templateId, plan.bodyParams, `setu-${i.template}`);
    if (!r.ok) return { ok: false, retryable: r.retryable, errorCode: r.errorCode, uncertain: r.uncertain };
    if (r.queued < 1) return { ok: false, retryable: false, errorCode: "NOT_QUEUED" };
    return { ok: true, providerMessageId: r.providerRef, ...(r.costCentiPaise !== null ? { costCentiPaise: r.costCentiPaise } : {}) };
  }

  sendBroadcast(i: BroadcastInput): Promise<BroadcastResult> {
    if (i.contacts.length === 0) return Promise.resolve({ ok: false, retryable: false, uncertain: false, errorCode: "NO_CONTACTS" });
    return this.sendBulk(i.contacts, i.templateId, i.bodyParams, i.label);
  }

  async sendText(_i: SendTextInput): Promise<SendResult> {
    return { ok: false, retryable: false, errorCode: "TEXT_NOT_SUPPORTED" };
  }
  async sendOptions(_i: SendOptionsInput): Promise<SendResult> {
    return { ok: false, retryable: false, errorCode: "TEXT_NOT_SUPPORTED" };
  }
  async sendDocument(_i: SendDocumentInput): Promise<SendResult> {
    return { ok: false, retryable: false, errorCode: "DOCUMENT_NOT_SUPPORTED" };
  }

  /** The panel does not forward incoming messages, so nothing is accepted. */
  async verifyWebhook(): Promise<boolean> {
    return false;
  }
  async parseWebhook(): Promise<InboundEvent[]> {
    return [];
  }
}

function toCount(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Maps the guide's status codes. Provider messages are matched, never stored (they may echo numbers). */
export function errorFor(status: number, json: Record<string, unknown> | null): { code: string; retryable: boolean; uncertain: boolean } {
  const msg = typeof json?.message === "string" ? json.message.toLowerCase() : "";
  switch (status) {
    case 400:
      if (msg.includes("balance")) return { code: "INSUFFICIENT_BALANCE", retryable: true, uncertain: false };
      if (msg.includes("sender")) return { code: "PANEL_SENDER_NOT_CONFIGURED", retryable: true, uncertain: false };
      if (msg.includes("template")) return { code: "PANEL_TEMPLATE_INVALID", retryable: false, uncertain: false };
      if (msg.includes("number") || msg.includes("contact") || msg.includes("phone")) return { code: "INVALID_NUMBER", retryable: false, uncertain: false };
      return { code: "PANEL_REJECTED", retryable: false, uncertain: false };
    case 401:
      return { code: "PANEL_AUTH_FAILED", retryable: true, uncertain: false };
    case 403:
      return { code: "PANEL_ACCOUNT_INACTIVE", retryable: true, uncertain: false };
    case 404:
      return { code: "PANEL_ACCOUNT_NOT_FOUND", retryable: false, uncertain: false };
    case 429:
      return { code: "PANEL_RATE_LIMITED", retryable: true, uncertain: false };
    case 502:
      // "could not fetch the template, or no messages were queued": nothing went out.
      return { code: "PANEL_NOT_QUEUED", retryable: true, uncertain: false };
    default:
      if (status >= 500 || status === 200) return { code: "SEND_UNCERTAIN", retryable: false, uncertain: true };
      return { code: "PANEL_REJECTED", retryable: false, uncertain: false };
  }
}

function parseTemplate(raw: unknown): ProviderTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const id = typeof t.id === "string" || typeof t.id === "number" ? String(t.id) : null;
  if (!id || !/^[A-Za-z0-9_.:-]{1,64}$/.test(id)) return null;
  if (typeof t.status === "string" && t.status.toUpperCase() !== "APPROVED") return null;
  const components = Array.isArray(t.components) ? (t.components as Record<string, unknown>[]) : [];
  const bodyComp = components.find((c) => typeof c?.type === "string" && c.type.toUpperCase() === "BODY");
  const body = typeof bodyComp?.text === "string" ? bodyComp.text : "";
  return {
    id,
    name: typeof t.name === "string" ? t.name.slice(0, 200) : id,
    language: typeof t.language === "string" ? t.language.slice(0, 20) : "",
    category: typeof t.category === "string" ? t.category.slice(0, 40) : "",
    body: body.slice(0, 2000),
    placeholders: countPlaceholders(body),
    hasCards: components.some((c) => typeof c?.type === "string" && c.type.toUpperCase() === "CAROUSEL"),
  };
}
