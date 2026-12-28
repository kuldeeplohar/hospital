import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestTenant, type TestTenant } from "@/test/db";
import { objectKey, storage, verifyFileToken } from "./index";
import { signFileToken } from "./file-token";

// Link signing reads env(); this test needs no control database, only a valid value.
process.env.CONTROL_DATABASE_URL ??= process.env.TENANT_DATABASE_ADMIN_URL;

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant("files");
});
afterAll(async () => t?.drop());

describe("files in the client database", () => {
  it("stores, reads and deletes a file in the client's own database", async () => {
    const key = objectKey("client-a", "documents", "pdf");
    const body = new Uint8Array([37, 80, 68, 70, 45, 1, 2, 3, 0, 255]);
    await expect(storage(t.db).put(key, body, "application/pdf")).resolves.toEqual({ key, sizeBytes: body.byteLength, mimeType: "application/pdf" });

    const file = await storage(t.db).read(key);
    expect(file?.mimeType).toBe("application/pdf");
    expect(Array.from(file!.bytes)).toEqual(Array.from(body));
    expect(Array.from(await storage(t.db).get(key))).toEqual(Array.from(body));

    await storage(t.db).delete(key);
    await expect(storage(t.db).read(key)).resolves.toBeNull();
    await expect(storage(t.db).get(key)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses keys that could escape the client prefix", async () => {
    await expect(storage(t.db).put("client-a/../client-b/x.pdf", new Uint8Array([1]), "application/pdf")).rejects.toThrow("Invalid storage key");
    await expect(storage(t.db).read("client-a/x y.pdf")).rejects.toThrow("Invalid storage key");
  });

  it("signed links open only while valid and unchanged", async () => {
    const key = "client-a/documents/2026-12/abc.pdf";
    const url = await storage(t.db).signedUrl(key, 300, "report.pdf");
    expect(url.startsWith("/api/files/")).toBe(true);
    const token = url.slice("/api/files/".length);
    expect(verifyFileToken(token)).toEqual({ clientId: "client-a", key, name: "report.pdf" });

    // Changed payload or signature: refused.
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ k: "client-b/documents/2026-12/abc.pdf", e: 9_999_999_999, n: null })).toString("base64url");
    expect(verifyFileToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyFileToken(`${payload}.${sig}x`)).toBeNull();
    expect(verifyFileToken("garbage")).toBeNull();

    // Expired: refused.
    const old = signFileToken(key, 60, undefined, Date.now() - 120_000);
    expect(verifyFileToken(old)).toBeNull();
  });
});
