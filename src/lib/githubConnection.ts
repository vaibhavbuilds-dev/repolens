import { prisma } from "@/lib/db";
import { byokEncryptionAvailable, decryptApiKey, encryptApiKey } from "@/lib/ai/byok";

/**
 * Per-user GitHub OAuth token, encrypted at rest with the same AES-256-GCM
 * envelope as BYOK keys (BYOK_ENCRYPTION_KEY). The plaintext token is only
 * decrypted server-side for that same user's private-repo import/reanalyze
 * and is never returned to the browser or logged. If encryption is not
 * configured we store nothing rather than storing a raw token.
 */
export const GITHUB_OAUTH_SCOPE = "read:user user:email repo";

export async function saveGitHubToken(userId: string, accessToken: string, scope?: string | null): Promise<boolean> {
  if (!accessToken || !byokEncryptionAvailable()) return false;
  const encrypted = encryptApiKey(accessToken);
  await prisma.gitHubConnection.upsert({
    where: { userId },
    create: { userId, ...encrypted, scope: scope ?? GITHUB_OAUTH_SCOPE },
    update: { ...encrypted, scope: scope ?? GITHUB_OAUTH_SCOPE },
  });
  return true;
}

export async function getGitHubToken(userId: string | null | undefined): Promise<string | null> {
  if (!userId || !byokEncryptionAvailable()) return null;
  const record = await prisma.gitHubConnection.findUnique({ where: { userId } });
  if (!record) return null;
  try { return decryptApiKey(record); } catch { return null; }
}

export async function deleteGitHubToken(userId: string): Promise<void> {
  await prisma.gitHubConnection.deleteMany({ where: { userId } });
}
