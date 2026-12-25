import { handleMessage, type BotDeps, type ConvState, type Lang } from "@/integrations/whatsapp/bot";
import type { RawWebhook, WhatsAppProvider } from "@/integrations/whatsapp/provider";
import type { Actor } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import type { SettingsService } from "@/modules/core/services/settings.service";
import type { AppointmentService } from "@/modules/appointments/services/appointment.service";
import type { PatientService } from "@/modules/patients/services/patient.service";
import type { ScheduleService } from "@/modules/schedule/services/schedule.service";
import { addDays, formatDate, formatIstDateTime, istDate } from "@/shared/dates";
import { AppError, StaleVersionError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";
import { normalizeIndianMobile } from "@/shared/validation/checks";
import { isStartWord, isStopWord, type WhatsAppSettings } from "../domain/types";
import type { WhatsAppRepository } from "../repositories/whatsapp.repository";
import type { MessagingService } from "./messaging.service";

type Repos = Pick<CoreRepositories, "audit"> & { whatsapp: WhatsAppRepository };

export const MAX_WEBHOOK_BYTES = 256 * 1024;

export type ReceiveOutcome =
  | { ok: true; inboundIds: string[]; duplicates: number }
  | { ok: false; status: number; reason: "BAD_SIGNATURE" | "IP_NOT_ALLOWED" | "TOO_LARGE" | "UNKNOWN_FORMAT" | "UNKNOWN_NUMBER" | "BOOKING_OFF" };

/**
 * Webhooks: verify, store, answer quickly; processing happens in the worker.
 * Duplicates are ignored by provider event id. Rejections are stored with a
 * reason but never with the message text.
 */
export class InboundService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos>,
    private readonly messaging: MessagingService,
    private readonly patients: PatientService,
    private readonly schedule: ScheduleService,
    private readonly appointments: AppointmentService,
    private readonly settings: SettingsService,
    private readonly waSettings: () => Promise<WhatsAppSettings>,
  ) {}

  async receive(provider: WhatsAppProvider, raw: RawWebhook): Promise<ReceiveOutcome> {
    const settings = await this.waSettings();
    const reject = async (reason: Exclude<ReceiveOutcome, { ok: true }>["reason"], status: number): Promise<ReceiveOutcome> => {
      await this.repos.whatsapp.rejectInbound({ providerEventId: `rejected:${crypto.randomUUID()}`, reason });
      return { ok: false, status, reason };
    };
    if (Buffer.byteLength(raw.body, "utf8") > MAX_WEBHOOK_BYTES) return reject("TOO_LARGE", 413);
    if (settings.ipAllowlist.length && (!raw.ip || !settings.ipAllowlist.includes(raw.ip))) return reject("IP_NOT_ALLOWED", 403);
    if (provider.capabilities().webhookSignature && !(await provider.verifyWebhook(raw))) return reject("BAD_SIGNATURE", 401);
    let events;
    try {
      events = await provider.parseWebhook(raw);
    } catch {
      return reject("UNKNOWN_FORMAT", 400);
    }
    const ids: string[] = [];
    let duplicates = 0;
    for (const e of events) {
      if (e.type !== "message") continue;
      const phone = normalizeIndianMobile(e.from) ?? (/^\+[1-9]\d{7,14}$/.test(e.from) ? e.from : null);
      if (!phone) {
        await this.repos.whatsapp.rejectInbound({ providerEventId: e.eventId, reason: "UNKNOWN_NUMBER" });
        continue;
      }
      const stored = await this.repos.whatsapp.storeInbound({ providerEventId: e.eventId, fromPhone: phone, kind: "message", payload: { text: e.text.slice(0, 2000), optionId: e.optionId ?? null } });
      if (stored.duplicate) duplicates++;
      else ids.push(stored.id);
    }
    return { ok: true, inboundIds: ids, duplicates };
  }

  /** Bot dependencies: everything goes through the public services of the other modules. */
  botDeps(actor: Actor): BotDeps {
    return {
      clinic: async () => {
        const p = await this.settings.get("clinic.profile");
        return { name: p.displayName, address: p.address, mapUrl: p.mapUrl, timings: p.timings, phone: p.phone };
      },
      patientsByPhone: async (phone) => (await this.patients.search({ q: phone.slice(-10), limit: 10 })).items.filter((p) => p.phone === phone).map((p) => ({ id: p.id, name: p.name })),
      registerPatient: async ({ name, ageYears, gender, phone }) => {
        const p = await this.patients.register(actor, {
          name, gender, dob: undefined, ageYears, phone, phoneMissingReason: undefined, email: undefined, address: undefined, city: undefined, pincode: undefined,
          bloodGroup: undefined, abhaNumber: undefined, guardianName: undefined, guardianRelation: undefined, notes: "Registered via WhatsApp",
          familyOfPatientId: undefined, familyRelation: undefined, allergies: [],
          acknowledgedWarnings: [{ code: "DUPLICATE_SUSPECT", reason: "Self-registered on WhatsApp; staff to review" }, { code: "CHILD_NO_GUARDIAN", reason: "Registered by family on WhatsApp" }],
          idempotencyKey: crypto.randomUUID().replace(/-/g, ""),
        });
        return { id: p.id, name: p.name };
      },
      doctors: async () => (await this.schedule.listDoctors({ websiteOnly: true })).map((d) => ({ id: d.id, name: d.name, specialization: d.specialization })),
      datesWithSlots: async (doctorId, days) => {
        const out: string[] = [];
        for (let i = 0; i < days; i++) {
          const d = addDays(istDate(), i);
          if ((await this.schedule.slots(doctorId, d)).some((s) => s.available)) out.push(d);
        }
        return out;
      },
      slots: async (doctorId, date) => (await this.schedule.slots(doctorId, date)).filter((s) => s.available).map((s) => s.startAt.toISOString()),
      hold: async (doctorId, startAt) => {
        try {
          const h = await this.appointments.hold(actor, { doctorId, startAt: new Date(startAt), source: "WHATSAPP" });
          return { ok: true, holdToken: h.holdToken! };
        } catch (e) {
          return { ok: false, code: e instanceof AppError ? e.code : "ERROR" };
        }
      },
      confirm: async (holdToken, patientId) => {
        try {
          const a = await this.appointments.confirmHold(actor, { holdToken, patientId });
          const d = await this.schedule.getDoctor(a.doctorId);
          return { ok: true, reference: a.id.slice(0, 6).toUpperCase(), startAt: a.startAt.toISOString(), doctorName: d.name };
        } catch (e) {
          return { ok: false, code: e instanceof AppError ? e.code : "ERROR" };
        }
      },
      release: (holdToken) => this.appointments.releaseHold(actor, holdToken),
      upcoming: async (patientIds) => {
        const list = await this.appointments.listForPatient(patientIds, 20);
        return list
          .filter((a) => (a.status === "BOOKED" || a.status === "CONFIRMED") && a.startAt.getTime() > Date.now())
          .map((a) => ({ id: a.id, version: a.version, startAt: a.startAt.toISOString(), doctorName: a.doctorName, patientName: a.patientName ?? "", doctorId: a.doctorId }));
      },
      cancel: async (apptId, version) => {
        try {
          await this.appointments.changeStatus(actor, { appointmentId: apptId, version, to: "CANCELLED", reason: "Cancelled by patient on WhatsApp" });
          return { ok: true };
        } catch (e) {
          return { ok: false, code: e instanceof AppError ? e.code : "ERROR" };
        }
      },
      reschedule: async (apptId, version, startAt) => {
        try {
          const a = await this.appointments.reschedule(actor, { appointmentId: apptId, version, startAt: new Date(startAt), reason: "Changed by patient on WhatsApp", acknowledgedWarnings: [{ code: "SAME_DAY_DUPLICATE", reason: "patient request" }] });
          const d = await this.schedule.getDoctor(a.doctorId);
          return { ok: true, reference: a.id.slice(0, 6).toUpperCase(), startAt: a.startAt.toISOString(), doctorName: d.name };
        } catch (e) {
          return { ok: false, code: e instanceof AppError ? e.code : "ERROR" };
        }
      },
      formatDateTime: (iso, lang: Lang) => formatIstDateTime(new Date(iso), lang),
      formatDate: (date, lang: Lang) => new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00Z`)) || formatDate(date, lang),
    };
  }

  /** Processes one stored inbound message (worker job). Idempotent: a message is processed once. */
  async process(actor: Actor, inboundId: string, now = new Date()): Promise<"processed" | "skipped"> {
    const msg = await this.repos.whatsapp.claimInbound(inboundId);
    if (!msg) return "skipped";
    const payload = (msg.payload ?? {}) as { text?: string; optionId?: string | null };
    const text = payload.text ?? "";
    const phone = msg.fromPhone;
    const settings = await this.waSettings();
    try {
      if (isStopWord(text)) {
        await this.uow.run(async (r) => {
          await r.whatsapp.optOut(phone, "whatsapp:STOP");
          await r.whatsapp.recordConsent({ branchId: actor.branchId, patientId: null, phone, kind: "MARKETING", granted: false, textVersion: "STOP", source: "whatsapp" }, actor.id);
          await this.touchConversation(r, phone, now);
          await this.messaging.enqueueText(r, { toPhone: phone, text: "You will not get offers or reminders you did not ask for. Reply START to turn them on again.\nअब आपको ऐसे संदेश नहीं आएँगे। दोबारा चालू करने के लिए START लिखें।", dedupeKey: `reply:${inboundId}:0` });
        });
      } else if (isStartWord(text) && (await this.repos.whatsapp.isOptedOut(phone))) {
        await this.uow.run(async (r) => {
          await r.whatsapp.optIn(phone);
          await this.touchConversation(r, phone, now);
          await this.messaging.enqueueText(r, { toPhone: phone, text: "Messages are on again. / संदेश फिर से चालू हैं।", dedupeKey: `reply:${inboundId}:0` });
        });
      } else if (!settings.bookingEnabled) {
        await this.uow.run(async (r) => {
          await this.touchConversation(r, phone, now);
          const p = await this.settings.get("clinic.profile", r);
          await this.messaging.enqueueText(r, { toPhone: phone, text: `WhatsApp booking is not available. Please call ${p.phone ?? "the clinic"}.\nव्हाट्सऐप बुकिंग उपलब्ध नहीं है। कृपया फ़ोन करें।`, dedupeKey: `reply:${inboundId}:0` });
        });
      } else {
        await this.runBot(actor, inboundId, phone, text, payload.optionId ?? undefined, now);
      }
      await this.repos.whatsapp.finishInbound(inboundId, "PROCESSED");
      return "processed";
    } catch (err) {
      await this.repos.whatsapp.finishInbound(inboundId, "FAILED");
      throw err;
    }
  }

  private async touchConversation(r: Repos, phone: string, now: Date) {
    const conv = await r.whatsapp.conversation(phone);
    await r.whatsapp.saveConversation(phone, { step: conv?.step ?? "LANG", language: conv?.language ?? "en", data: conv?.data ?? {}, invalidCount: conv?.invalidCount ?? 0, humanTakeover: conv?.humanTakeover ?? false, lastInboundAt: now }, conv ? conv.version : null);
  }

  private async runBot(actor: Actor, inboundId: string, phone: string, text: string, optionId: string | undefined, now: Date) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const conv = await this.repos.whatsapp.conversation(phone);
      const prev: ConvState | null = conv
        ? { step: conv.step as ConvState["step"], language: conv.language === "hi" ? "hi" : "en", data: conv.data as ConvState["data"], invalidCount: conv.invalidCount, humanTakeover: conv.humanTakeover }
        : null;
      const { state, replies } = await handleMessage(prev, { phone, text, optionId, lastInboundAt: conv?.lastInboundAt ?? null, now }, this.botDeps(actor));
      try {
        await this.uow.run(async (r) => {
          await r.whatsapp.saveConversation(phone, { ...state, lastInboundAt: now }, conv ? conv.version : null);
          for (const [i, rep] of replies.entries()) {
            await this.messaging.enqueueText(r, { toPhone: phone, text: rep.text, options: rep.options, dedupeKey: `reply:${inboundId}:${i}` });
          }
        });
        return;
      } catch (e) {
        if (!(e instanceof StaleVersionError) && !(e as { code?: string }).code?.startsWith("P2002")) throw e;
        // another message from the same number was processed first: re-run on the fresh state
      }
    }
  }

  takeoverList() {
    return this.repos.whatsapp.takeoverList();
  }

  async endTakeover(actor: Actor, phone: string) {
    await this.repos.whatsapp.setTakeover(phone, false);
    await this.repos.audit.append(actor, { action: "whatsapp.takeover.end", entity: "Conversation", entityId: phone.slice(-4) });
  }

  pending(limit = 50) {
    return this.repos.whatsapp.pendingInbound(limit);
  }
}
