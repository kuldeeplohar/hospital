import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { restoreExport } from "@/shared/db/restore";
import { dropDatabaseIfExists } from "@/shared/db/migrator";
import { ZipWriter } from "@/shared/zip";
import { createTestTenant, type TestTenant } from "@/test/db";
import { makeDoctor, makePatient } from "@/test/fixtures";
import { newKey } from "@/test/keys";
import pg from "pg";

let t: TestTenant;
const restored = `test_restore_${Date.now()}`;

beforeAll(async () => {
  t = await createTestTenant("bk");
  const d = await makeDoctor(t);
  const p = await makePatient(t, "Backup Patient");
  await t.c.patients.addAllergy(t.actor, { patientId: p.id, allergen: "Sulfa", severity: "MILD" });
  const tok = await t.c.opd.createWalkInToken(t.actor, { patientId: p.id, doctorId: d.id, priority: "NORMAL", idempotencyKey: newKey() });
  const inv = await t.c.billing.createDraft(t.actor, { patientId: p.id, encounterId: tok.encounterId, idempotencyKey: newKey() });
  const fin = await t.c.billing.finalize({ ...t.actor, roleKeys: ["owner"] }, { invoiceId: inv.id, version: inv.version, acknowledgedWarnings: [] });
  await t.c.billing.collect(t.actor, { patientId: p.id, invoiceId: fin.id, amount: 20000, mode: "CASH", reference: undefined, asAdvance: false, counter: "MAIN", idempotencyKey: newKey() });
});
afterAll(async () => {
  await dropDatabaseIfExists(process.env.TENANT_DATABASE_ADMIN_URL!, restored);
  await t?.drop();
});

describe("backup and restore drill", () => {
  it("export -> restore into a new database -> every table's row count matches; data and guards intact", async () => {
    const chunks: Uint8Array[] = [];
    const zip = new ZipWriter((c) => { chunks.push(new Uint8Array(c)); });
    await t.c.exports.write((n, c) => zip.add(n, c), { clientSlug: "bk", schemaVersion: null });
    await zip.finish();
    const buf = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.length; }
    const res = await restoreExport(process.env.TENANT_DATABASE_ADMIN_URL!, buf, restored);
    expect(res.mismatches).toEqual([]);
    expect(res.rows).toBeGreaterThan(20);
    const url = new URL(process.env.TENANT_DATABASE_ADMIN_URL!);
    url.pathname = `/${restored}`;
    const c = new pg.Client({ connectionString: url.toString() });
    await c.connect();
    try {
      const inv = await c.query(`SELECT "totalPaise", "paidPaise", "duePaise" FROM "Invoice" WHERE status = 'FINAL'`);
      expect(Number(inv.rows[0].duePaise)).toBe(Number(inv.rows[0].totalPaise) - Number(inv.rows[0].paidPaise));
      await expect(c.query(`DELETE FROM "AuditLog"`)).rejects.toThrow(/SETU_IMMUTABLE/);
      await expect(c.query(`DELETE FROM "Invoice" WHERE status = 'FINAL'`)).rejects.toThrow(/SETU_IMMUTABLE/);
      const audit = await c.query(`INSERT INTO "AuditLog" (action, entity) VALUES ('after.restore', 'Test') RETURNING id`);
      expect(Number(audit.rows[0].id)).toBeGreaterThan(1);
    } finally {
      await c.end();
    }
  });

  it("refuses to restore over an existing database", async () => {
    await expect(restoreExport(process.env.TENANT_DATABASE_ADMIN_URL!, new Uint8Array(), restored)).rejects.toThrow();
  });
});
