import { describe, expect, it } from "vitest";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "./crypto.js";

describe("auth/crypto", () => {
  it("hashes and verifies passwords with unique salts", async () => {
    const hash1 = await hashPassword("correct-horse-battery-staple");
    const hash2 = await hashPassword("correct-horse-battery-staple");

    expect(hash1).not.toBe(hash2);
    expect(await verifyPassword("correct-horse-battery-staple", hash1)).toBe(true);
    expect(await verifyPassword("wrong-password", hash1)).toBe(false);
    expect(await verifyPassword("anything", "malformed")).toBe(false);
  });

  it("generates opaque session tokens and deterministic sha256 hashes", async () => {
    const token = generateOpaqueToken(32);
    expect(token).toHaveLength(64);
    const h1 = await sha256Hex(token);
    const h2 = await sha256Hex(token);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });
});
