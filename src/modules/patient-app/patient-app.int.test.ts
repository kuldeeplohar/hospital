import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makePatient } from "@/test/fixtures";
import { PatientAppService } from "./services/patient-app.service";

let t: TestTenant;
let code = "482913";
let app: PatientAppService;

beforeAll(async () => {
  t = await createTestTenant("app");
  app = new PatientAppService(t.c.repos, t.c.uow as never, t.c.messaging, t.c.settings, { secret: "s".repeat(40), newCode: () => code });
});
afterAll(async () => t?.drop());

describe("Patient app sign-in", () => {
  it("unknown numbers get the same answer and no code; known numbers get a WhatsApp code stored only as a hash", async () => {
    await expect(app.requestCode("9123400001", "en")).resolves.toBeUndefined();
    expect(await t.db.patientLoginCode.count({ where: { phone: "+919123400001" } })).toBe(0);
    await makePatient(t, "App Mother", "+919123400002");
    await makePatient(t, "App Child", "+919123400002");
    code = "482913";
    await app.requestCode("91234 00002", "en");
    const row = await t.db.patientLoginCode.findFirstOrThrow({ where: { phone: "+919123400002" } });
    expect(row.codeHash).not.toContain("482913");
    const msg = await t.db.outboxMessage.findFirstOrThrow({ where: { toPhone: "+919123400002", templateKey: "login_code" } });
    expect(JSON.stringify(msg.payload)).toContain("482913");
    const { token } = await app.verifyCode("9123400002", "482913");
    const s = await app.session(token);
    expect(s?.phone).toBe("+919123400002");
    expect((await app.family(s!.phone)).map((p) => p.name).sort()).toEqual(["App Child", "App Mother"]);
    // A used code cannot be used again.
    await expect(app.verifyCode("9123400002", "482913")).rejects.toMatchObject({ code: "CODE_INVALID" });
    await app.signOut(token);
    expect(await app.session(token)).toBeNull();
  });

  it("locks after five wrong tries, even with the right code afterwards; limits codes per number", async () => {
    await makePatient(t, "App Locked", "+919123400003");
    code = "777111";
    await app.requestCode("9123400003", "hi");
    for (let i = 0; i < 5; i++) await expect(app.verifyCode("9123400003", `11111${i}`)).rejects.toMatchObject({ code: "CODE_INVALID" });
    await expect(app.verifyCode("9123400003", "777111")).rejects.toMatchObject({ code: "CODE_INVALID" });
    await app.requestCode("9123400003", "hi");
    await app.requestCode("9123400003", "hi");
    await expect(app.requestCode("9123400003", "hi")).rejects.toMatchObject({ code: "TOO_MANY_CODES" });
    await expect(app.verifyCode("9123400003", "12345")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(app.requestCode("12345", "en")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("expired codes and forged or expired sessions are refused", async () => {
    await makePatient(t, "App Expired", "+919123400004");
    code = "555666";
    await app.requestCode("9123400004", "en");
    await t.db.patientLoginCode.updateMany({ where: { phone: "+919123400004" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(app.verifyCode("9123400004", "555666")).rejects.toMatchObject({ code: "CODE_INVALID" });
    expect(await app.session("not-a-real-token-but-long-enough-123")).toBeNull();
    expect(await app.session(undefined)).toBeNull();
    code = "555667";
    await t.db.patientLoginCode.deleteMany({ where: { phone: "+919123400004" } });
    await app.requestCode("9123400004", "en");
    const { token } = await app.verifyCode("9123400004", "555667");
    await t.db.patientAppSession.updateMany({ where: { phone: "+919123400004" }, data: { createdAt: new Date(Date.now() - 7_200_000), expiresAt: new Date(Date.now() - 1000) } });
    expect(await app.session(token)).toBeNull();
  });
});
