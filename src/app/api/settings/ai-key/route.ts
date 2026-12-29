import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/authz";
import {
  byokEncryptionAvailable,
  checkAiRateLimit,
  deleteByokKey,
  getByokStatus,
  looksLikeGeminiKey,
  saveByokKey,
  testGeminiKey,
} from "@/lib/ai/byok";

const schema = z.object({ apiKey: z.string().trim().min(20).max(300) });

function unauthorized() {
  return NextResponse.json({ error: { code: "AUTH_REQUIRED", message: "Sign in first." } }, { status: 401 });
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorized();
  return NextResponse.json(await getByokStatus(user.id));
}

export async function PUT(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorized();
  if (!byokEncryptionAvailable()) {
    return NextResponse.json(
      { error: { code: "BYOK_UNAVAILABLE", message: "Key storage is not configured on this server yet (BYOK_ENCRYPTION_KEY missing). Your key was NOT saved." } },
      { status: 503 }
    );
  }
  if (!checkAiRateLimit(`byok-save:${user.id}`, 10, 60_000)) {
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many attempts. Wait a minute." } }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !looksLikeGeminiKey(parsed.data.apiKey)) {
    return NextResponse.json(
      { error: { code: "INVALID_KEY", message: "That does not look like a Gemini API key. Copy the full key from Google AI Studio." } },
      { status: 400 }
    );
  }
  const status = await saveByokKey(user.id, parsed.data.apiKey);
  return NextResponse.json(status);
}

export async function DELETE() {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorized();
  await deleteByokKey(user.id);
  return NextResponse.json(await getByokStatus(user.id));
}

/** POST { apiKey } tests a candidate key; POST {} tests the saved key. */
export async function POST(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorized();
  if (!checkAiRateLimit(`byok-test:${user.id}`, 10, 60_000)) {
    return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Too many tests. Wait a minute." } }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { apiKey?: string } | null;
  if (body?.apiKey) {
    if (!looksLikeGeminiKey(body.apiKey)) {
      return NextResponse.json({ ok: false, message: "That does not look like a Gemini API key." });
    }
    return NextResponse.json(await testGeminiKey(body.apiKey));
  }
  const { resolveUserAIStatus } = await import("@/lib/ai/byok");
  const status = await resolveUserAIStatus(user.id);
  if (!status.configured || !status.apiKey) {
    return NextResponse.json({ ok: false, message: "No saved key to test. Paste your key first." });
  }
  return NextResponse.json(await testGeminiKey(status.apiKey));
}
