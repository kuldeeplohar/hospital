import { limits } from "@/shared/config/limits";
import { checkName } from "@/shared/validation/checks";
import { hindiDigitsToAscii } from "@/shared/validation/normalize";

/**
 * WhatsApp booking conversation. The state is stored in the database between
 * messages. Every reply must belong to the current step; choices must match
 * what was offered to this same number. In an emergency the bot never books.
 */
export type Lang = "en" | "hi";

export interface BotOption {
  id: string;
  title: string;
}

export interface BotReply {
  text: string;
  options?: BotOption[];
}

export interface ConvState {
  step: Step;
  language: Lang;
  data: BotData;
  invalidCount: number;
  humanTakeover: boolean;
}

type Step =
  | "LANG" | "MENU" | "PICK_PATIENT" | "NEW_NAME" | "NEW_AGE" | "NEW_GENDER" | "PICK_DOCTOR" | "PICK_DATE" | "PICK_SLOT" | "CONFIRM"
  | "PICK_APPT" | "CONFIRM_CANCEL" | "STAFF";

interface BotData {
  flow?: "book" | "reschedule" | "cancel";
  offered?: BotOption[];
  history?: Step[];
  patientId?: string;
  newName?: string;
  newAge?: number;
  doctorId?: string;
  date?: string;
  startAt?: string;
  holdToken?: string;
  apptId?: string;
  apptVersion?: number;
  [k: string]: unknown;
}

export interface BotDeps {
  clinic(): Promise<{ name: string; address?: string | null; mapUrl?: string | null; timings?: string | null; phone?: string | null }>;
  patientsByPhone(phone: string): Promise<{ id: string; name: string }[]>;
  registerPatient(input: { name: string; ageYears: number; gender: "MALE" | "FEMALE" | "OTHER"; phone: string }): Promise<{ id: string; name: string }>;
  doctors(): Promise<{ id: string; name: string; specialization: string | null }[]>;
  datesWithSlots(doctorId: string, days: number): Promise<string[]>;
  slots(doctorId: string, date: string): Promise<string[]>;
  hold(doctorId: string, startAt: string): Promise<{ ok: true; holdToken: string } | { ok: false; code: string }>;
  confirm(holdToken: string, patientId: string): Promise<{ ok: true; reference: string; startAt: string; doctorName: string } | { ok: false; code: string }>;
  release(holdToken: string): Promise<void>;
  upcoming(patientIds: string[]): Promise<{ id: string; version: number; startAt: string; doctorName: string; patientName: string; doctorId: string }[]>;
  cancel(apptId: string, version: number): Promise<{ ok: boolean; code?: string }>;
  reschedule(apptId: string, version: number, startAt: string): Promise<{ ok: true; reference: string; startAt: string; doctorName: string } | { ok: false; code: string }>;
  formatDateTime(iso: string, lang: Lang): string;
  formatDate(date: string, lang: Lang): string;
}

const T = {
  welcome: { en: "Namaste! Welcome to {clinic}. Please choose a language.", hi: "नमस्ते! {clinic} में आपका स्वागत है। भाषा चुनें।" },
  menu: { en: "How can we help?", hi: "हम कैसे मदद करें?" },
  book: { en: "Book appointment", hi: "अपॉइंटमेंट बुक करें" },
  mine: { en: "My appointments", hi: "मेरे अपॉइंटमेंट" },
  reschedule: { en: "Change time", hi: "समय बदलें" },
  cancel: { en: "Cancel appointment", hi: "अपॉइंटमेंट रद्द करें" },
  timing: { en: "Clinic timing", hi: "क्लिनिक का समय" },
  address: { en: "Address", hi: "पता" },
  staff: { en: "Talk to staff", hi: "स्टाफ से बात करें" },
  pickPatient: { en: "Who is the appointment for?", hi: "अपॉइंटमेंट किसके लिए है?" },
  newPatient: { en: "New patient", hi: "नया मरीज़" },
  askName: { en: "Please type the patient's full name.", hi: "कृपया मरीज़ का पूरा नाम लिखें।" },
  badName: { en: "Please type a name with at least 2 letters.", hi: "कृपया कम से कम 2 अक्षर का नाम लिखें।" },
  askAge: { en: "Patient's age in years? (for example 35)", hi: "मरीज़ की उम्र कितने साल है? (जैसे 35)" },
  badAge: { en: "Please type age as a number from 0 to 120.", hi: "कृपया उम्र 0 से 120 के बीच अंक में लिखें।" },
  askGender: { en: "Gender?", hi: "लिंग?" },
  male: { en: "Male", hi: "पुरुष" }, female: { en: "Female", hi: "महिला" }, other: { en: "Other", hi: "अन्य" },
  pickDoctor: { en: "Choose a doctor.", hi: "डॉक्टर चुनें।" },
  pickDate: { en: "Choose a date.", hi: "तारीख चुनें।" },
  noDates: { en: "Sorry, no free time in the next 7 days. Please call the clinic.", hi: "माफ़ कीजिए, अगले 7 दिन में कोई खाली समय नहीं। कृपया क्लिनिक को फ़ोन करें।" },
  pickSlot: { en: "Choose a time.", hi: "समय चुनें।" },
  slotTaken: { en: "That time was just taken. Please choose another.", hi: "वह समय अभी बुक हो गया। कृपया दूसरा चुनें।" },
  holdExpired: { en: "The time we held for you has expired. Please choose again.", hi: "आपके लिए रोका समय निकल गया। फिर से चुनें।" },
  confirmBook: { en: "Confirm: {patient} with {doctor} on {time}?", hi: "पक्का करें: {patient}, {doctor} के साथ, {time}?" },
  confirmReschedule: { en: "Change the appointment to {time}?", hi: "अपॉइंटमेंट {time} पर बदलें?" },
  yes: { en: "Yes, confirm", hi: "हाँ, पक्का करें" }, no: { en: "No", hi: "नहीं" },
  booked: { en: "Booked! {doctor} on {time}. Ref: {ref}.\n{address}", hi: "बुक हो गया! {doctor}, {time}। रेफ़: {ref}।\n{address}" },
  cancelledByUser: { en: "Okay, not booked.", hi: "ठीक है, बुक नहीं किया।" },
  none: { en: "You have no upcoming appointments.", hi: "आपका कोई आने वाला अपॉइंटमेंट नहीं है।" },
  pickAppt: { en: "Choose the appointment.", hi: "अपॉइंटमेंट चुनें।" },
  confirmCancel: { en: "Cancel the appointment on {time}?", hi: "{time} का अपॉइंटमेंट रद्द करें?" },
  cancelled: { en: "Your appointment is cancelled.", hi: "आपका अपॉइंटमेंट रद्द हो गया।" },
  rescheduled: { en: "Done. New time: {doctor} on {time}. Ref: {ref}.", hi: "हो गया। नया समय: {doctor}, {time}। रेफ़: {ref}।" },
  timingText: { en: "Clinic timing: {timings}", hi: "क्लिनिक का समय: {timings}" },
  addressText: { en: "{address}", hi: "{address}" },
  staffWill: { en: "A staff member will reply soon. Type MENU to go back.", hi: "स्टाफ जल्द जवाब देगा। वापस जाने के लिए MENU लिखें।" },
  unclear: { en: "Sorry, I did not understand. Please choose from the list.", hi: "माफ़ कीजिए, समझ नहीं आया। कृपया सूची में से चुनें।" },
  offerStaff: { en: "Would you like to talk to our staff? Choose 'Talk to staff' or type MENU.", hi: "क्या आप हमारे स्टाफ से बात करना चाहेंगे? 'स्टाफ से बात करें' चुनें या MENU लिखें।" },
  timedOut: { en: "Your earlier session timed out.", hi: "आपका पिछला सत्र समय से बंद हो गया।" },
  emergency: { en: "This sounds like an emergency. Please call the clinic{phone} or 112 right now. We cannot book emergencies on WhatsApp.", hi: "यह इमरजेंसी लगती है। कृपया अभी क्लिनिक{phone} या 112 पर फ़ोन करें। इमरजेंसी व्हाट्सऐप पर बुक नहीं होती।" },
  failed: { en: "Sorry, something went wrong. Please try again or call the clinic.", hi: "माफ़ कीजिए, कुछ गड़बड़ हुई। फिर कोशिश करें या क्लिनिक को फ़ोन करें।" },
  outsideWindow: { en: "Bookings are open only for the coming days.", hi: "बुकिंग सिर्फ़ आने वाले दिनों के लिए खुली है।" },
};

type Key = keyof typeof T;
const tr = (k: Key, l: Lang, p: Record<string, string> = {}) => T[k][l].replace(/\{(\w+)\}/g, (_m, n: string) => p[n] ?? "");

const EMERGENCY = /(emergency|accident|unconscious|chest pain|heart attack|bleeding|can'?t breathe|not breathing|stroke|seizure|poison|इमरजेंसी|एमरजेंसी|दुर्घटना|बेहोश|सीने में दर्द|खून बह|सांस नहीं|साँस नहीं|ज़हर|जहर|दौरा|\b112\b|\b108\b)/i;
const MENU_WORDS = new Set(["menu", "मेन्यू", "मेनू", "main menu", "hi", "hello", "namaste", "नमस्ते", "start"]);
const BACK_WORDS = new Set(["back", "पीछे", "वापस", "0"]);

export function isEmergency(text: string): boolean {
  return EMERGENCY.test(text);
}

export function initialState(): ConvState {
  return { step: "LANG", language: "en", data: {}, invalidCount: 0, humanTakeover: false };
}

function normalize(text: string): string {
  return hindiDigitsToAscii(text.normalize("NFC")).trim().replace(/\s+/g, " ");
}

/** Accept only an option that was offered at this step: by id (button), number (numbered text) or exact title. */
function pick(input: { text: string; optionId?: string }, offered: BotOption[] | undefined): BotOption | null {
  if (!offered?.length) return null;
  if (input.optionId) return offered.find((o) => o.id === input.optionId) ?? null;
  const t = normalize(input.text).toLowerCase();
  const n = Number(t);
  if (Number.isInteger(n) && n >= 1 && n <= offered.length) return offered[n - 1]!;
  return offered.find((o) => o.title.toLowerCase() === t) ?? null;
}

interface Ctx {
  phone: string;
  deps: BotDeps;
  state: ConvState;
  replies: BotReply[];
}

function ask(ctx: Ctx, step: Step, text: string, options?: BotOption[]) {
  const s = ctx.state;
  if (s.step !== step) s.data.history = [...(s.data.history ?? []), s.step].slice(-10);
  s.step = step;
  s.data.offered = options;
  ctx.replies.push(options ? { text, options } : { text });
}

function menuOptions(l: Lang): BotOption[] {
  return (["book", "mine", "reschedule", "cancel", "timing", "address", "staff"] as const).map((k) => ({ id: k, title: tr(k, l) }));
}

async function showMenu(ctx: Ctx, prefix?: string) {
  const l = ctx.state.language;
  ctx.state.data = { history: [] };
  ctx.state.invalidCount = 0;
  ask(ctx, "MENU", prefix ? `${prefix}\n${tr("menu", l)}` : tr("menu", l), menuOptions(l));
}

async function askDoctor(ctx: Ctx) {
  const l = ctx.state.language;
  const doctors = await ctx.deps.doctors();
  if (doctors.length === 1) {
    ctx.state.data.doctorId = doctors[0]!.id;
    return askDate(ctx);
  }
  ask(ctx, "PICK_DOCTOR", tr("pickDoctor", l), doctors.slice(0, 9).map((d) => ({ id: d.id, title: d.specialization ? `${d.name} (${d.specialization})` : d.name })));
}

async function askDate(ctx: Ctx) {
  const l = ctx.state.language;
  const dates = await ctx.deps.datesWithSlots(ctx.state.data.doctorId!, 7);
  if (!dates.length) {
    return showMenu(ctx, tr("noDates", l));
  }
  ask(ctx, "PICK_DATE", tr("pickDate", l), dates.map((d) => ({ id: d, title: ctx.deps.formatDate(d, l) })));
}

async function askSlot(ctx: Ctx, prefix?: string) {
  const l = ctx.state.language;
  const slots = (await ctx.deps.slots(ctx.state.data.doctorId!, ctx.state.data.date!)).slice(0, 9);
  if (!slots.length) return askDate(ctx);
  ask(ctx, "PICK_SLOT", prefix ? `${prefix}\n${tr("pickSlot", l)}` : tr("pickSlot", l), slots.map((s) => ({ id: s, title: ctx.deps.formatDateTime(s, l).split(", ").pop() ?? s })));
}

async function addressText(ctx: Ctx) {
  const c = await ctx.deps.clinic();
  return [c.name, c.address, c.mapUrl].filter(Boolean).join("\n");
}

async function startBooking(ctx: Ctx) {
  const l = ctx.state.language;
  ctx.state.data.flow = "book";
  const patients = await ctx.deps.patientsByPhone(ctx.phone);
  if (!patients.length) return ask(ctx, "NEW_NAME", tr("askName", l));
  ask(ctx, "PICK_PATIENT", tr("pickPatient", l), [...patients.slice(0, 8).map((p) => ({ id: p.id, title: p.name })), { id: "new", title: tr("newPatient", l) }]);
}

async function startApptFlow(ctx: Ctx, flow: "reschedule" | "cancel" | "mine") {
  const l = ctx.state.language;
  const patients = await ctx.deps.patientsByPhone(ctx.phone);
  const list = patients.length ? await ctx.deps.upcoming(patients.map((p) => p.id)) : [];
  if (!list.length) return showMenu(ctx, tr("none", l));
  if (flow === "mine") {
    return showMenu(ctx, list.map((a) => `• ${a.patientName}: ${a.doctorName}, ${ctx.deps.formatDateTime(a.startAt, l)}`).join("\n"));
  }
  ctx.state.data.flow = flow;
  ctx.state.data.appts = list.map((a) => ({ id: a.id, version: a.version, doctorId: a.doctorId, startAt: a.startAt }));
  ask(ctx, "PICK_APPT", tr("pickAppt", l), list.slice(0, 9).map((a) => ({ id: a.id, title: `${a.patientName} — ${ctx.deps.formatDateTime(a.startAt, l)}` })));
}

async function unclear(ctx: Ctx) {
  const l = ctx.state.language;
  ctx.state.invalidCount++;
  if (ctx.state.invalidCount >= limits.whatsapp.maxUnclearReplies) {
    ctx.state.invalidCount = 0;
    ctx.state.data = { history: [] };
    ctx.state.step = "MENU";
    ctx.state.data.offered = [{ id: "staff", title: tr("staff", l) }, ...menuOptions(l).filter((o) => o.id !== "staff")];
    ctx.replies.push({ text: tr("offerStaff", l), options: ctx.state.data.offered });
    return;
  }
  const last = ctx.state.data.offered;
  ctx.replies.push(last ? { text: tr("unclear", l), options: last } : { text: tr("unclear", l) });
}

/**
 * Handles one incoming message and returns the replies plus the next state.
 * `lastInboundAt` decides the timeout.
 */
export async function handleMessage(
  prev: ConvState | null,
  input: { phone: string; text: string; optionId?: string; lastInboundAt: Date | null; now: Date },
  deps: BotDeps,
): Promise<{ state: ConvState; replies: BotReply[] }> {
  const state: ConvState = prev ? structuredClone(prev) : initialState();
  const ctx: Ctx = { phone: input.phone, deps, state, replies: [] };
  const text = normalize(input.text);
  const lower = text.toLowerCase();
  const l = () => state.language;

  if (isEmergency(text)) {
    const c = await deps.clinic();
    ctx.replies.push({ text: tr("emergency", state.language, { phone: c.phone ? ` (${c.phone})` : "" }) });
    return { state, replies: ctx.replies };
  }

  // Timeout: a stale conversation starts again from the menu (any held slot is released).
  const timedOut = prev && input.lastInboundAt && input.now.getTime() - input.lastInboundAt.getTime() > limits.whatsapp.conversationTimeoutMinutes * 60_000;
  if (timedOut && state.step !== "LANG") {
    if (state.data.holdToken) await deps.release(state.data.holdToken);
    state.humanTakeover = false;
    await showMenu(ctx, tr("timedOut", l()));
    return { state, replies: ctx.replies };
  }

  if (MENU_WORDS.has(lower)) {
    if (state.data.holdToken) await deps.release(state.data.holdToken);
    state.humanTakeover = false;
    if (!prev || state.step === "LANG") {
      const c = await deps.clinic();
      ask(ctx, "LANG", tr("welcome", "en", { clinic: c.name }) + "\n" + tr("welcome", "hi", { clinic: c.name }), [{ id: "en", title: "English" }, { id: "hi", title: "हिन्दी" }]);
      return { state, replies: ctx.replies };
    }
    await showMenu(ctx);
    return { state, replies: ctx.replies };
  }

  if (state.humanTakeover) return { state, replies: [] }; // staff is replying

  if (BACK_WORDS.has(lower) && state.data.history?.length) {
    if (state.data.holdToken) {
      await deps.release(state.data.holdToken);
      state.data.holdToken = undefined;
    }
    const back = state.data.history.pop()!;
    state.invalidCount = 0;
    switch (back) {
      case "PICK_DOCTOR": await askDoctor(ctx); break;
      case "PICK_DATE": await askDate(ctx); break;
      case "PICK_SLOT": await askSlot(ctx); break;
      case "PICK_PATIENT": await startBooking(ctx); break;
      default: await showMenu(ctx);
    }
    ctx.state.data.history = state.data.history; // do not re-push
    return { state, replies: ctx.replies };
  }

  switch (state.step) {
    case "LANG": {
      if (!prev) {
        const c = await deps.clinic();
        ask(ctx, "LANG", tr("welcome", "en", { clinic: c.name }) + "\n" + tr("welcome", "hi", { clinic: c.name }), [{ id: "en", title: "English" }, { id: "hi", title: "हिन्दी" }]);
        break;
      }
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.language = o.id === "hi" ? "hi" : "en";
      await showMenu(ctx);
      break;
    }
    case "MENU": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.invalidCount = 0;
      if (o.id === "book") await startBooking(ctx);
      else if (o.id === "mine") await startApptFlow(ctx, "mine");
      else if (o.id === "reschedule") await startApptFlow(ctx, "reschedule");
      else if (o.id === "cancel") await startApptFlow(ctx, "cancel");
      else if (o.id === "timing") { const c = await deps.clinic(); await showMenu(ctx, tr("timingText", l(), { timings: c.timings ?? "-" })); }
      else if (o.id === "address") await showMenu(ctx, tr("addressText", l(), { address: await addressText(ctx) }));
      else if (o.id === "staff") { state.humanTakeover = true; state.step = "STAFF"; ctx.replies.push({ text: tr("staffWill", l()) }); }
      break;
    }
    case "PICK_PATIENT": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.invalidCount = 0;
      if (o.id === "new") ask(ctx, "NEW_NAME", tr("askName", l()));
      else { state.data.patientId = o.id; await askDoctor(ctx); }
      break;
    }
    case "NEW_NAME": {
      if (checkName(text)) { state.invalidCount++; ctx.replies.push({ text: tr("badName", l()) }); if (state.invalidCount >= limits.whatsapp.maxUnclearReplies) await unclear(ctx); break; }
      state.invalidCount = 0;
      state.data.newName = text;
      ask(ctx, "NEW_AGE", tr("askAge", l()));
      break;
    }
    case "NEW_AGE": {
      const n = Number(text);
      if (!Number.isInteger(n) || n < 0 || n > limits.ageYears.max) { state.invalidCount++; ctx.replies.push({ text: tr("badAge", l()) }); if (state.invalidCount >= limits.whatsapp.maxUnclearReplies) await unclear(ctx); break; }
      state.invalidCount = 0;
      state.data.newAge = n;
      ask(ctx, "NEW_GENDER", tr("askGender", l()), [{ id: "MALE", title: tr("male", l()) }, { id: "FEMALE", title: tr("female", l()) }, { id: "OTHER", title: tr("other", l()) }]);
      break;
    }
    case "NEW_GENDER": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      try {
        const p = await deps.registerPatient({ name: state.data.newName!, ageYears: state.data.newAge!, gender: o.id as "MALE" | "FEMALE" | "OTHER", phone: input.phone });
        state.data.patientId = p.id;
        await askDoctor(ctx);
      } catch {
        ctx.replies.push({ text: tr("failed", l()) });
        await showMenu(ctx);
      }
      break;
    }
    case "PICK_DOCTOR": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.invalidCount = 0;
      state.data.doctorId = o.id;
      await askDate(ctx);
      break;
    }
    case "PICK_DATE": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.invalidCount = 0;
      state.data.date = o.id;
      await askSlot(ctx);
      break;
    }
    case "PICK_SLOT": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      state.invalidCount = 0;
      state.data.startAt = o.id;
      if (state.data.flow === "reschedule") {
        ask(ctx, "CONFIRM", tr("confirmReschedule", l(), { time: deps.formatDateTime(o.id, l()) }), [{ id: "yes", title: tr("yes", l()) }, { id: "no", title: tr("no", l()) }]);
        break;
      }
      const held = await deps.hold(state.data.doctorId!, o.id);
      if (!held.ok) { await askSlot(ctx, held.code === "SLOT_TAKEN" ? tr("slotTaken", l()) : tr("outsideWindow", l())); break; }
      state.data.holdToken = held.holdToken;
      const patients = await deps.patientsByPhone(input.phone);
      const doctors = await deps.doctors();
      ask(ctx, "CONFIRM", tr("confirmBook", l(), {
        patient: patients.find((p) => p.id === state.data.patientId)?.name ?? "",
        doctor: doctors.find((d) => d.id === state.data.doctorId)?.name ?? "",
        time: deps.formatDateTime(o.id, l()),
      }), [{ id: "yes", title: tr("yes", l()) }, { id: "no", title: tr("no", l()) }]);
      break;
    }
    case "CONFIRM": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      if (o.id === "no") {
        if (state.data.holdToken) await deps.release(state.data.holdToken);
        await showMenu(ctx, tr("cancelledByUser", l()));
        break;
      }
      if (state.data.flow === "reschedule") {
        const res = await deps.reschedule(state.data.apptId!, state.data.apptVersion!, state.data.startAt!);
        if (!res.ok) { await askSlot(ctx, res.code === "SLOT_TAKEN" ? tr("slotTaken", l()) : tr("failed", l())); break; }
        await showMenu(ctx, tr("rescheduled", l(), { doctor: res.doctorName, time: deps.formatDateTime(res.startAt, l()), ref: res.reference }));
        break;
      }
      const res = await deps.confirm(state.data.holdToken!, state.data.patientId!);
      if (!res.ok) { state.data.holdToken = undefined; await askSlot(ctx, res.code === "HOLD_EXPIRED" || res.code === "HOLD_NOT_FOUND" ? tr("holdExpired", l()) : tr("slotTaken", l())); break; }
      await showMenu(ctx, tr("booked", l(), { doctor: res.doctorName, time: deps.formatDateTime(res.startAt, l()), ref: res.reference, address: await addressText(ctx) }));
      break;
    }
    case "PICK_APPT": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      const appt = (state.data.appts as { id: string; version: number; doctorId: string; startAt: string }[]).find((a) => a.id === o.id)!;
      state.data.apptId = appt.id;
      state.data.apptVersion = appt.version;
      if (state.data.flow === "cancel") {
        ask(ctx, "CONFIRM_CANCEL", tr("confirmCancel", l(), { time: deps.formatDateTime(appt.startAt, l()) }), [{ id: "yes", title: tr("yes", l()) }, { id: "no", title: tr("no", l()) }]);
      } else {
        state.data.doctorId = appt.doctorId;
        await askDate(ctx);
      }
      break;
    }
    case "CONFIRM_CANCEL": {
      const o = pick(input, state.data.offered);
      if (!o) { await unclear(ctx); break; }
      if (o.id === "no") { await showMenu(ctx); break; }
      const res = await deps.cancel(state.data.apptId!, state.data.apptVersion!);
      await showMenu(ctx, res.ok ? tr("cancelled", l()) : tr("failed", l()));
      break;
    }
    case "STAFF":
      break;
  }
  return { state, replies: ctx.replies };
}
