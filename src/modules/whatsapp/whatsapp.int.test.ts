import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@/integrations/whatsapp/mock.provider";
import { systemActor } from "@/modules/core/domain/types";
import { addDays, istDate } from "@/shared/dates";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient, tomorrowAt } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
let mock: MockProvider;
let down: MockProvider;
const SECRET = "test-secret";

beforeAll(async () => {
  t = await createTestTenant("wa");
  await makeDoctor(t, { name: "Dr Bot" });
  const store = { record: (p: string, d: "IN" | "OUT", b: Record<string, unknown>) => t.c.repos.whatsapp.recordTest(p, d, b) };
  mock = new MockProvider(store, SECRET);
  down = new MockProvider(store, SECRET, { down: true });
});
afterAll(async () => t?.drop());

const actor = () => systemActor("whatsapp", t.branchId);

/** Patient sends a message: signed webhook -> store -> process -> relay. Returns the bot's replies. */
async function say(phone: string, text: string, optionId?: string) {
  const before = (await t.c.repos.whatsapp.testMessages(phone, 1000)).length;
  const r = await t.c.inbound.receive(mock, mock.buildInbound(phone, text, crypto.randomUUID(), optionId));
  if (!r.ok) throw new Error(r.reason);
  for (const id of r.inboundIds) await t.c.inbound.process(actor(), id);
  await t.c.messaging.relay(mock);
  const all = await t.c.repos.whatsapp.testMessages(phone, 1000);
  return all.slice(before).filter((m) => m.direction === "OUT").map((m) => m.body as { text?: string; options?: { id: string; title: string }[] });
}

describe("WhatsApp booking conversation (mock provider)", () => {
  it("full booking: greeting, language, new patient, doctor, date, slot, confirm", async () => {
    const phone = "+919111111111";
    let r = await say(phone, "hi");
    expect(r[0]?.options?.map((o) => o.id)).toEqual(["en", "hi"]);
    r = await say(phone, "2"); // Hindi by number (numbered-text fallback works too)
    expect(r[0]?.text).toContain("हम कैसे मदद");
    r = await say(phone, "", "book");
    expect(r[0]?.text).toContain("पूरा नाम");
    r = await say(phone, "सुमन देवी");
    r = await say(phone, "४२"); // Hindi digits accepted
    r = await say(phone, "", "FEMALE");
    // one doctor -> straight to dates
    expect(r[0]?.options?.length).toBeGreaterThan(0);
    r = await say(phone, "1");
    const slot = r[0]?.options?.[0];
    expect(slot).toBeTruthy();
    r = await say(phone, "", slot!.id);
    expect(r[0]?.options?.map((o) => o.id)).toEqual(["yes", "no"]);
    r = await say(phone, "", "yes");
    expect(r.find((x) => x.text)?.text).toMatch(/बुक हो गया/);
    const appts = await t.db.appointment.findMany({ where: { source: "WHATSAPP", status: "BOOKED" } });
    expect(appts).toHaveLength(1);
    // The appointment confirmation template also went out through the outbox.
    const outbox = await t.c.messaging.list("SENT", 100);
    expect(outbox.some((m) => m.templateKey === "appointment_confirmation" && m.toPhone === phone)).toBe(true);
  });

  it("several family members on one number: choose who the appointment is for", async () => {
    const phone = "+919222222222";
    await makePatient(t, "Ravi Kumar", phone);
    await makePatient(t, "Sita Kumari", phone);
    await say(phone, "hi");
    await say(phone, "1");
    const r = await say(phone, "", "book");
    expect(r[0]?.options?.map((o) => o.title)).toEqual(expect.arrayContaining(["Ravi Kumar", "Sita Kumari", "New patient"]));
  });

  it("a slot taken meanwhile: the bot offers fresh slots", async () => {
    const phone = "+919333333333";
    await makePatient(t, "Late Tapper", phone);
    await say(phone, "hi");
    await say(phone, "1");
    await say(phone, "", "book");
    let r = await say(phone, "1"); // patient
    r = await say(phone, "1"); // date
    const slot = r[0]!.options![0]!;
    // Someone at reception books that exact slot first.
    const other = await makePatient(t, "Reception Booker");
    const doctor = (await t.c.schedule.listDoctors())[0]!;
    await t.c.appointments.book(t.actor, { patientId: other.id, doctorId: doctor.id, startAt: new Date(slot.id), source: "RECEPTION", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() });
    r = await say(phone, "", slot.id);
    expect(r[0]?.text).toMatch(/just taken/);
    expect(r[0]?.options?.some((o) => o.id === slot.id)).toBe(false);
  });

  it("replies that do not belong to the current step are not accepted; 3 unclear replies offer staff", async () => {
    const phone = "+919444444444";
    await say(phone, "hi");
    await say(phone, "1");
    let r = await say(phone, "banana");
    expect(r[0]?.text).toMatch(/did not understand/);
    r = await say(phone, "", "some-old-option-id");
    r = await say(phone, "99");
    expect(r[0]?.text).toMatch(/talk to our staff/);
    expect(r[0]?.options?.[0]?.id).toBe("staff");
  });

  it("back and menu work; talk to staff hands over", async () => {
    const phone = "+919555555555";
    await say(phone, "hi");
    await say(phone, "1");
    await say(phone, "", "book");
    let r = await say(phone, "menu");
    expect(r[0]?.text).toMatch(/How can we help/);
    r = await say(phone, "", "staff");
    expect(r[0]?.text).toMatch(/staff member/);
    r = await say(phone, "hello?");
    expect(r).toHaveLength(0); // bot stays quiet while staff handles it
    expect((await t.c.inbound.takeoverList()).some((c) => c.phone === phone)).toBe(true);
  });

  it("emergency: never books, tells to call the clinic or 112", async () => {
    const r = await say("+919666666666", "chest pain please help");
    expect(r[0]?.text).toMatch(/112/);
    expect(r[0]?.options).toBeUndefined();
  });

  it("timeout: an old conversation restarts from the menu", async () => {
    const phone = "+919777777777";
    await say(phone, "hi");
    await say(phone, "1");
    await say(phone, "", "book");
    await t.db.conversation.update({ where: { phone }, data: { lastInboundAt: new Date(Date.now() - 2 * 3_600_000) } });
    const r = await say(phone, "1");
    expect(r[0]?.text).toMatch(/timed out/);
  });

  it("STOP and BAND KARO stop non-essential messages at once", async () => {
    const phone = "+919888888888";
    await say(phone, "hi");
    await say(phone, "BAND KARO");
    expect(await t.c.messaging.isOptedOut(phone)).toBe(true);
    // A marketing (non-essential) message is now cancelled at send time.
    await t.c.uow.run((r) => t.c.messaging.enqueueTemplate(r, { branchId: t.branchId, kind: "review", toPhone: phone, patientId: null, template: "review_request", language: "en", variables: ["Clinic", "https://x"], dedupeKey: `rev:${phone}` }));
    await t.c.messaging.relay(mock);
    const rev = (await t.c.messaging.list(undefined, 200)).find((m) => m.dedupeKey === `rev:${phone}`);
    expect(rev?.status).toBe("FAILED");
    expect(rev?.lastErrorCode).toBe("OPTED_OUT");
  });
});

describe("webhook safety", () => {
  it("duplicate webhooks are ignored", async () => {
    const raw = mock.buildInbound("+919000011111", "hi", "dup-event-1");
    const a = await t.c.inbound.receive(mock, raw);
    const b = await t.c.inbound.receive(mock, raw);
    expect(a.ok && a.inboundIds.length).toBe(1);
    expect(b.ok && b.inboundIds.length).toBe(0);
    expect(b.ok && b.duplicates).toBe(1);
  });

  it("forged signature, oversized body and unknown format are rejected; reason stored without text", async () => {
    const raw = mock.buildInbound("+919000022222", "secret medical text");
    const forged = await t.c.inbound.receive(mock, { ...raw, headers: { "x-mock-signature": "0".repeat(64) } });
    expect(forged).toMatchObject({ ok: false, reason: "BAD_SIGNATURE" });
    const big = await t.c.inbound.receive(mock, { ...raw, body: "x".repeat(300_000) });
    expect(big).toMatchObject({ ok: false, reason: "TOO_LARGE" });
    const body = JSON.stringify({ hello: "world" });
    const unknown = await t.c.inbound.receive(mock, { headers: { "x-mock-signature": mock.sign(body) }, body, ip: null });
    expect(unknown).toMatchObject({ ok: false, reason: "UNKNOWN_FORMAT" });
    const rejected = await t.db.inboundMessage.findMany({ where: { status: "REJECTED" } });
    expect(rejected.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(rejected)).not.toContain("secret medical text");
  });

  it("message text is removed after processing", async () => {
    const r = await t.c.inbound.receive(mock, mock.buildInbound("+919000033333", "my private words"));
    if (!r.ok) throw new Error("rejected");
    await t.c.inbound.process(actor(), r.inboundIds[0]!);
    const row = await t.db.inboundMessage.findUnique({ where: { id: r.inboundIds[0]! } });
    expect(row?.payload).toBeNull();
    expect(row?.status).toBe("PROCESSED");
  });
});

describe("outbox", () => {
  it("free-form text outside the 24-hour window is not sent; unapproved templates are not sent", async () => {
    const phone = "+919000044444";
    await t.c.uow.run((r) => t.c.messaging.enqueueText(r, { toPhone: phone, text: "hello", dedupeKey: `ff:${phone}` }));
    await t.c.uow.run((r) => t.c.messaging.enqueueTemplate(r, { branchId: t.branchId, kind: "x", toPhone: phone, patientId: null, template: "review_request", language: "en", variables: ["a", "b"], dedupeKey: `tpl:${phone}` }));
    await t.c.messaging.relay(mock);
    const list = await t.c.messaging.list(undefined, 300);
    expect(list.find((m) => m.dedupeKey === `ff:${phone}`)?.lastErrorCode).toBe("OUTSIDE_24H_WINDOW");
    expect(list.find((m) => m.dedupeKey === `tpl:${phone}`)?.lastErrorCode).toMatch(/TEMPLATE_NOT_APPROVED|NO_MARKETING_CONSENT/);
  });

  it("missing template variables are blocked before sending", async () => {
    await t.c.uow.run((r) => t.c.messaging.enqueueTemplate(r, { branchId: t.branchId, kind: "x", toPhone: "+919000055555", patientId: null, template: "appointment_reminder", language: "en", variables: ["Clinic", "", "today"], dedupeKey: "var-missing" }));
    await t.c.messaging.relay(mock);
    expect((await t.c.messaging.list(undefined, 300)).find((m) => m.dedupeKey === "var-missing")?.lastErrorCode).toBe("TEMPLATE_VARIABLES_MISSING");
  });

  it("provider down: OPD and billing keep working; messages wait and retry with backoff, then send once", async () => {
    const p = await makePatient(t, "Outage Patient", "+919000066666");
    const doctor = (await t.c.schedule.listDoctors())[0]!;
    const appt = await t.c.appointments.book(t.actor, { patientId: p.id, doctorId: doctor.id, startAt: tomorrowAt(16, 30), source: "PHONE", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() });
    expect(appt.status).toBe("BOOKED");
    const res = await t.c.messaging.relay(down);
    expect(res.retried).toBeGreaterThan(0);
    const msg = (await t.c.messaging.list(undefined, 300)).find((m) => m.dedupeKey === `appt-confirm:${appt.id}`)!;
    expect(msg.status).toBe("PENDING");
    expect(msg.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    // Later, provider back up:
    await t.c.messaging.relay(mock, new Date(Date.now() + 5 * 60_000));
    const sent = (await t.c.messaging.list(undefined, 300)).find((m) => m.dedupeKey === `appt-confirm:${appt.id}`)!;
    expect(sent.status).toBe("SENT");
    const copies = (await t.c.repos.whatsapp.testMessages("+919000066666", 100)).filter((m) => (m.body as { template?: string }).template === "appointment_confirmation");
    expect(copies).toHaveLength(1);
  });

  it("two relays at the same time never send a message twice", async () => {
    const phone = "+919000077777";
    const p = await makePatient(t, "Parallel Relay", phone);
    const doctor = (await t.c.schedule.listDoctors())[0]!;
    await t.c.appointments.book(t.actor, { patientId: p.id, doctorId: doctor.id, startAt: tomorrowAt(16, 45), source: "PHONE", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() });
    await Promise.all([t.c.messaging.relay(mock), t.c.messaging.relay(mock), t.c.messaging.relay(mock)]);
    const copies = (await t.c.repos.whatsapp.testMessages(phone, 100)).filter((m) => m.direction === "OUT");
    expect(copies).toHaveLength(1);
  });

  it("a message stuck in SENDING (crash) is failed for staff review, not resent", async () => {
    await t.c.uow.run((r) => t.c.messaging.enqueueTemplate(r, { branchId: t.branchId, kind: "x", toPhone: "+919000088888", patientId: null, template: "appointment_reminder", language: "en", variables: ["C", "D", "T"], dedupeKey: "stuck-1" }));
    await t.db.outboxMessage.update({ where: { dedupeKey: "stuck-1" }, data: { status: "SENDING", lockedUntil: new Date(Date.now() - 1000) } });
    await t.c.messaging.relay(mock);
    const m = (await t.c.messaging.list(undefined, 300)).find((x) => x.dedupeKey === "stuck-1");
    expect(m?.status).toBe("FAILED");
    expect(m?.lastErrorCode).toBe("UNKNOWN_DELIVERY");
  });

  it("buttons not supported: options go as numbered text", async () => {
    const store = { record: (p: string, d: "IN" | "OUT", b: Record<string, unknown>) => t.c.repos.whatsapp.recordTest(p, d, b) };
    const plain = new MockProvider(store, SECRET, { buttons: false });
    const phone = "+919000099999";
    const r = await t.c.inbound.receive(plain, plain.buildInbound(phone, "hi"));
    if (!r.ok) throw new Error("rejected");
    await t.c.inbound.process(actor(), r.inboundIds[0]!);
    await t.c.messaging.relay(plain);
    const out = (await t.c.repos.whatsapp.testMessages(phone, 10)).find((m) => m.direction === "OUT")!;
    expect((out.body as { text: string }).text).toMatch(/1\. English\n2\. हिन्दी/);
  });
});

describe("reports", () => {
  it("day summary and range reports run on real data", async () => {
    const s = await t.c.reports.today();
    expect(s).toHaveProperty("collectionPaise");
    const r = await t.c.reports.range(addDays(istDate(), -7), istDate());
    expect(r.byDay).toHaveLength(8);
    await expect(t.c.reports.range(addDays(istDate(), -400), istDate())).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});
