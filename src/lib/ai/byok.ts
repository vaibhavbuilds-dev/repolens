import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import type { AIProviderStatus } from "./provider";

/**
 * Bring-your-own-key (BYOK) Gemini keys.
 * Each user's key is encrypted at rest with AES-256-GCM. The plaintext key is
 * never returned to the browser, never logged, and only decrypted server-side
 * for that same user's AI requests. There is deliberately NO fallback to a
 * server GEMINI_API_KEY for signed-in users, so the owner's quota is never
 * spent by other people.
 */

export function byokEncryptionAvailable(): boolean {
  const secret = process.env.BYOK_ENCRYPTION_KEY?.trim();
  return Boolean(secret && secret.length >= 32);
}

function encryptionKey(): Buffer {
  const secret = process.env.BYOK_ENCRYPTION_KEY?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("BYOK_ENCRYPTION_KEY is not configured (needs 32+ characters).");
  }
  // Accept a base64/hex 32-byte key directly, otherwise derive via SHA-256.
  const asBase64 = Buffer.from(secret, "base64");
  if (asBase64.length === 32 && asBase64.toString("base64") === secret) return asBase64;
  if (/^[0-9a-fA-F]{64}$/.test(secret)) return Buffer.from(secret, "hex");
  return createHash("sha256").update(secret).digest();
}

export interface EncryptedKey {
  ciphertext: string;
  iv: string;
  authTag: string;
  last4: string;
}

export function encryptApiKey(plaintext: string): EncryptedKey {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    last4: plaintext.slice(-4),
  };
}

export function decryptApiKey(record: { ciphertext: string; iv: string; authTag: string }): string {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(record.iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function maskApiKey(last4: string): string {
  return `••••••••${last4}`;
}

/**
 * Loose shape check only; Google is the authority via the test call.
 * Accepts both the classic AIza... keys and the newer AQ.... keys Google
 * AI Studio now issues (the dot in AQ. keys must not be rejected), plus
 * surrounding whitespace from copy-paste. No strict prefix check: the
 * Test key API call decides whether a key is actually valid.
 */
export function looksLikeGeminiKey(value: string): boolean {
  return /^[A-Za-z0-9._\-]{20,300}$/.test(value.trim());
}

export interface ByokKeyStatus {
  configured: boolean;
  provider: "gemini";
  maskedKey: string | null;
  encryptionAvailable: boolean;
  updatedAt: string | null;
}

export async function getByokStatus(userId: string): Promise<ByokKeyStatus> {
  const record = await prisma.userAiKey.findUnique({
    where: { userId },
    select: { last4: true, updatedAt: true },
  });
  return {
    configured: Boolean(record),
    provider: "gemini",
    maskedKey: record ? maskApiKey(record.last4) : null,
    encryptionAvailable: byokEncryptionAvailable(),
    updatedAt: record?.updatedAt.toISOString() ?? null,
  };
}

export async function saveByokKey(userId: string, apiKey: string): Promise<ByokKeyStatus> {
  const encrypted = encryptApiKey(apiKey.trim());
  await prisma.userAiKey.upsert({
    where: { userId },
    create: { userId, provider: "gemini", ...encrypted },
    update: { provider: "gemini", ...encrypted },
  });
  return getByokStatus(userId);
}

export async function deleteByokKey(userId: string): Promise<void> {
  await prisma.userAiKey.deleteMany({ where: { userId } });
}

/**
 * Provider status for one signed-in user: their own Gemini key or nothing.
 * The returned apiKey is server-only and must never be serialized to a client.
 */
export async function resolveUserAIStatus(userId: string): Promise<AIProviderStatus> {
  const unavailable: AIProviderStatus = {
    configured: false,
    provider: null,
    model: null,
    envHint: "Add your own free Gemini API key in Settings to enable AI answers.",
  };
  if (!byokEncryptionAvailable()) return unavailable;
  const record = await prisma.userAiKey.findUnique({ where: { userId } });
  if (!record) return unavailable;
  try {
    const apiKey = decryptApiKey(record);
    return {
      configured: true,
      provider: "gemini",
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
      envHint: "Your own Gemini key (Settings)",
      apiKey,
    };
  } catch {
    return unavailable;
  }
}

/** Test a candidate key against Google without storing or logging it. */
export async function testGeminiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey.trim() },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }],
          generationConfig: { maxOutputTokens: 5 },
        }),
        signal: controller.signal,
      }
    );
    if (response.ok) return { ok: true, message: "Key works. AI answers will use your own Gemini quota." };
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      return { ok: false, message: "Google rejected this key. Check you copied the full key from Google AI Studio." };
    }
    if (response.status === 429) {
      return { ok: false, message: "Key is valid but its quota is exhausted right now. Try again later." };
    }
    return { ok: false, message: `Google returned HTTP ${response.status}. Try again in a moment.` };
  } catch {
    return { ok: false, message: "Could not reach Google to test the key. Check connection and retry." };
  } finally {
    clearTimeout(timer);
  }
}

// Simple per-user rate limit for AI calls (in-memory; resets on redeploy).
const aiCallWindows = new Map<string, number[]>();
export function checkAiRateLimit(userId: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const calls = (aiCallWindows.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (calls.length >= limit) return false;
  calls.push(now);
  aiCallWindows.set(userId, calls);
  return true;
}
