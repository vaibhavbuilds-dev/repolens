export const PUBLIC_DEMO_SLUG = "taskpulse-demo";

/** The one pre-made demo anyone may open without GitHub login. Read-only:
 *  only the ownerless bundled fixture qualifies, never a user project. */
export function isPublicDemoProject(p: { slug?: string | null; sourceType?: string | null; userId?: string | null } | null | undefined): boolean {
  return Boolean(p && p.slug === PUBLIC_DEMO_SLUG && p.sourceType === "DEMO" && !p.userId);
}

export const GUEST_DEMO_USER = { id: "guest-demo", githubLogin: "" } as const;
