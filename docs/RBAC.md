# RBAC
Roles: owner, admin, developer, analyst, viewer, billing_manager. Central matrix in
src/lib/workspace/permissions.ts, enforced server-side on workspace/project/health/billing APIs.
Billing manager has billing access only — no project/source access. Inviters cannot grant owner or a
role above their own. Last owner cannot be removed. UI hiding is never the authorization.
