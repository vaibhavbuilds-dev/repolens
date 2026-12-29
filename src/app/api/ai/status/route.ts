import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authz";
import { resolveUserAIStatus } from "@/lib/ai/byok";

/**
 * AI status for the signed-in user, based on their own BYOK key.
 * The decrypted key is server-only and is never included in the response.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({
      configured: false,
      provider: null,
      model: null,
      envHint: "Sign in and add your own free Gemini API key in Settings to enable AI answers.",
    });
  }
  const status = await resolveUserAIStatus(user.id);
  return NextResponse.json({
    configured: status.configured,
    provider: status.provider,
    model: status.model,
    envHint: status.envHint,
  });
}
