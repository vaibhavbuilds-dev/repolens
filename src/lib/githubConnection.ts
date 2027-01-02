import { getToken } from "next-auth/jwt";

/**
 * Private-repository access via the user's own GitHub OAuth token.
 * The token lives only inside the encrypted, httpOnly NextAuth session JWT
 * (set in src/auth.ts at sign-in, never copied into the session object, so
 * it is never exposed to the browser). Server routes decrypt it here for
 * that same user's private-repo import/reanalyze. Nothing is stored in the
 * database; signing out or session expiry (30 days) ends access, and the
 * user can revoke it any time in GitHub Settings > Applications.
 */
export const GITHUB_OAUTH_SCOPE = "read:user user:email repo";

export async function getGitHubTokenFromRequest(req: Request): Promise<string | null> {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  try {
    const token = await getToken({ req: req as never, secret });
    const access = (token as { githubAccessToken?: unknown } | null)?.githubAccessToken;
    return typeof access === "string" && access ? access : null;
  } catch {
    return null;
  }
}
