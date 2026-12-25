import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockVideoProvider } from "@/integrations/video/providers";
import { createTenantContainer } from "@/shared/container";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient, tomorrowAt } from "@/test/fixtures";
import { newKey } from "@/test/keys";

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant("video");
});
afterAll(async () => t?.drop());

describe("Video consultation", () => {
  it("is refused when no provider is configured", async () => {
    const off = createTenantContainer(t.db, { videoProvider: null });
    await expect(off.video.start(t.actor, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "VIDEO_NOT_CONFIGURED" });
  });

  it("creates one private room per appointment and sends the patient link once", async () => {
    const c = createTenantContainer(t.db, { videoProvider: new MockVideoProvider("http://demo.localhost:3000") });
    const d = await makeDoctor(t);
    const p = await makePatient(t, "Video Patient", "+919123400010");
    const appt = await c.appointments.book(t.actor, { patientId: p.id, doctorId: d.id, startAt: tomorrowAt(11), source: "RECEPTION", reason: undefined, acknowledgedWarnings: [], idempotencyKey: newKey() });
    const a = await c.video.start(t.actor, appt.id);
    const b = await c.video.start(t.actor, appt.id);
    expect(b.id).toBe(a.id);
    expect(a.roomName).toMatch(/^setu-[A-Za-z0-9]{10,}$/);
    expect(await t.db.outboxMessage.count({ where: { templateKey: "video_link", toPhone: "+919123400010" } })).toBe(1);
    const cancelled = await c.appointments.book(t.actor, { patientId: p.id, doctorId: d.id, startAt: tomorrowAt(12), source: "RECEPTION", reason: undefined, acknowledgedWarnings: [{ code: "SAME_DAY_DUPLICATE", reason: "second visit" }], idempotencyKey: newKey() });
    await t.db.appointment.update({ where: { id: cancelled.id }, data: { status: "CANCELLED" } });
    await expect(c.video.start(t.actor, cancelled.id)).rejects.toMatchObject({ code: "APPOINTMENT_NOT_ACTIVE" });
  });
});
