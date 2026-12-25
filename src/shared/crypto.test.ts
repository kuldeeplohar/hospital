import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, maskSecret, needsReencryption, parseKeyRing } from "./crypto";

const k = () => randomBytes(32).toString("base64");

describe("versioned encryption", () => {
  it("round-trips and uses the newest key", () => {
    const ring = parseKeyRing(`v1:${k()},v2:${k()}`);
    const c = encrypt("postgres://secret", ring);
    expect(c.startsWith("v2:")).toBe(true);
    expect(decrypt(c, ring)).toBe("postgres://secret");
  });
  it("old ciphertext stays readable after key rotation", () => {
    const v1 = k();
    const old = encrypt("hello", parseKeyRing(`v1:${v1}`));
    const ring = parseKeyRing(`v1:${v1},v2:${k()}`);
    expect(decrypt(old, ring)).toBe("hello");
    expect(needsReencryption(old, ring)).toBe(true);
  });
  it("tampering is detected", () => {
    const ring = parseKeyRing(`v1:${k()}`);
    const c = encrypt("hello", ring).split(":");
    c[3] = Buffer.from("evil").toString("base64url");
    expect(() => decrypt(c.join(":"), ring)).toThrow();
  });
  it("rejects keys that are not 32 bytes", () => {
    expect(() => parseKeyRing(`v1:${randomBytes(16).toString("base64")}`)).toThrow();
  });
  it("masks secrets to the last 4 characters", () => {
    expect(maskSecret("abcd1234wxyz")).toBe("••••wxyz");
  });
});
