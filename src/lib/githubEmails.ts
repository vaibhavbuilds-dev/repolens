export type GitHubEmail = { email?: string; primary?: boolean; verified?: boolean; visibility?: string | null };

/** Only addresses GitHub itself marks verified count. A profile email string
 *  proves nothing. Returns verified addresses (primary first), lowercased. */
export function selectVerifiedEmails(emails: GitHubEmail[] | null | undefined): string[] {
  if (!Array.isArray(emails)) return [];
  const verified = emails.filter((e) => e?.verified === true && typeof e.email === "string" && e.email.includes("@"));
  verified.sort((a, b) => Number(b.primary ?? false) - Number(a.primary ?? false));
  return [...new Set(verified.map((e) => e.email!.trim().toLowerCase()))];
}

/** Fetch the authenticated user's emails from GitHub. Token is used
 *  server-side only and never stored or returned to the browser. */
export async function fetchVerifiedEmails(accessToken: string): Promise<string[]> {
  try {
    const res = await fetch("https://api.github.com/user/emails", {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    return selectVerifiedEmails((await res.json()) as GitHubEmail[]);
  } catch { return []; }
}
