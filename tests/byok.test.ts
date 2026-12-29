import { describe, it, expect, beforeEach, vi } from "vitest";

process.env.BYOK_ENCRYPTION_KEY = "test-encryption-secret-at-least-32-chars-long";

import {
  encryptApiKey,
  decryptApiKey,
  maskApiKey,
  looksLikeGeminiKey,
  checkAiRateLimit,
  byokEncryptionAvailable,
} from "../src/lib/ai/byok";

describe("BYOK encryption", () => {
  it("round-trips and never stores plaintext", () => {
    const key = "AIzaSyExampleKey1234567890abcd";
    const enc = encryptApiKey(key);
    expect(enc.ciphertext).not.toContain(key);
    expect(enc.last4).toBe("abcd");
    expect(decryptApiKey(enc)).toBe(key);
  });

  it("uses a fresh IV each time", () => {
    const a = encryptApiKey("AIzaSyExampleKey1234567890abcd");
    const b = encryptApiKey("AIzaSyExampleKey1234567890abcd");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("rejects tampered ciphertext", () => {
    const enc = encryptApiKey("AIzaSyExampleKey1234567890abcd");
    const tampered = { ...enc, ciphertext: Buffer.from("tampered-data-here!!").toString("base64") };
    expect(() => decryptApiKey(tampered)).toThrow();
  });

  it("masks to last 4 only", () => {
    expect(maskApiKey("abcd")).toBe("••••••••abcd");
    expect(maskApiKey("abcd")).not.toContain("AIza");
  });

  it("validates key shape loosely", () => {
    expect(looksLikeGeminiKey("AIzaSyExampleKey1234567890abcd")).toBe(true);
    expect(looksLikeGeminiKey("short")).toBe(false);
    expect(looksLikeGeminiKey("has spaces in it............")).toBe(false);
  });

  it("accepts both classic AIza and new AQ. Gemini key formats", () => {
    expect(looksLikeGeminiKey("AIzaSyExampleClassicKey_1234567890")).toBe(true);
    expect(looksLikeGeminiKey("AQ.Ab8RN6ExampleNewFormatKey_1234567890")).toBe(true);
    // Copy-paste whitespace around the key is fine; it is trimmed before use.
    expect(looksLikeGeminiKey("  AQ.Ab8RN6ExampleNewFormatKey_1234567890\n")).toBe(true);
    expect(looksLikeGeminiKey("  AIzaSyExampleClassicKey_1234567890  ")).toBe(true);
  });

  it("reports encryption availability from env", () => {
    expect(byokEncryptionAvailable()).toBe(true);
  });

  it("rate limits per user", () => {
    const user = `u-${Date.now()}`;
    for (let i = 0; i < 3; i++) expect(checkAiRateLimit(user, 3, 60_000)).toBe(true);
    expect(checkAiRateLimit(user, 3, 60_000)).toBe(false);
    expect(checkAiRateLimit("other-user", 3, 60_000)).toBe(true);
  });
});

describe("BYOK provider selection", () => {
  beforeEach(() => vi.resetModules());

  it("signed-in user without key gets Static Mode even if server key exists", async () => {
    process.env.GEMINI_API_KEY = "server-owner-key-should-not-be-used";
    vi.doMock("@/lib/db", () => ({
      prisma: { userAiKey: { findUnique: async () => null } },
    }));
    const { resolveUserAIStatus } = await import("../src/lib/ai/byok");
    const status = await resolveUserAIStatus("user-1");
    expect(status.configured).toBe(false);
    expect(status.apiKey).toBeUndefined();
    delete process.env.GEMINI_API_KEY;
  });

  it("user with saved key resolves to their own key only", async () => {
    const enc = encryptApiKey("AIzaSyOwnKey1234567890xyz9");
    vi.doMock("@/lib/db", () => ({
      prisma: { userAiKey: { findUnique: async () => ({ ...enc, userId: "user-2" }) } },
    }));
    const { resolveUserAIStatus } = await import("../src/lib/ai/byok");
    const status = await resolveUserAIStatus("user-2");
    expect(status.configured).toBe(true);
    expect(status.provider).toBe("gemini");
    expect(status.apiKey).toBe("AIzaSyOwnKey1234567890xyz9");
  });
});
