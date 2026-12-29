export const ROLES = ["owner","admin","developer","analyst","viewer","billing_manager"] as const;
export type Role = typeof ROLES[number];
export const PERMISSIONS = [
  "workspace:read","workspace:manage","workspace:delete","workspace:transfer",
  "members:read","members:invite","members:manage_roles","members:remove",
  "project:read","project:create","project:manage","analysis:run","health:run","health:read",
  "memory:contribute","memory:approve","reports:export",
  "billing:read","billing:manage",
] as const;
export type Permission = typeof PERMISSIONS[number];

const MATRIX: Record<Role, Permission[]> = {
  owner: [...PERMISSIONS],
  admin: ["workspace:read","workspace:manage","members:read","members:invite","members:manage_roles","members:remove","project:read","project:create","project:manage","analysis:run","health:run","health:read","memory:contribute","memory:approve","reports:export","billing:read"],
  developer: ["workspace:read","members:read","project:read","project:create","analysis:run","health:run","health:read","memory:contribute","reports:export"],
  analyst: ["workspace:read","members:read","project:read","health:run","health:read","reports:export"],
  viewer: ["workspace:read","members:read","project:read","health:read"],
  // Billing manager deliberately has NO project/source access.
  billing_manager: ["workspace:read","members:read","billing:read","billing:manage"],
};
export function can(role: string | null | undefined, permission: Permission): boolean {
  if (!role || !(role in MATRIX)) return false;
  return MATRIX[role as Role].includes(permission);
}
export function permissionsFor(role: string): Permission[] {
  return role in MATRIX ? [...MATRIX[role as Role]] : [];
}
/** Roles an inviter may grant: never owner, never above own rank. */
const RANK: Record<Role, number> = { owner: 5, admin: 4, developer: 3, analyst: 2, viewer: 1, billing_manager: 1 };
export function canInviteRole(inviterRole: string, targetRole: string): boolean {
  if (!can(inviterRole, "members:invite")) return false;
  if (targetRole === "owner" || !(targetRole in RANK)) return false;
  return RANK[targetRole as Role] <= RANK[inviterRole as Role];
}
export function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return base || "workspace";
}

export function roleRank(role: string): number { return role in RANK ? RANK[role as Role] : -1; }
/** Actor may change target only if strictly above target (owner may change anyone
 *  except last-owner rules enforced in route); nobody grants above own rank,
 *  and only an owner grants owner (via explicit transfer, not role edit). */
export function canManageMember(actorRole: string, targetRole: string, newRole?: string): boolean {
  if (!can(actorRole, "members:manage_roles")) return false;
  if (newRole !== undefined) {
    if (!(newRole in RANK)) return false;
    if (newRole === "owner") return false; // ownership only via transfer action
    if (RANK[newRole as Role] > RANK[actorRole as Role]) return false;
  }
  if (actorRole === "owner") return true;
  return roleRank(actorRole) > roleRank(targetRole);
}
export function emailsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}
