# Workspaces (Change 5)
Personal workspace is auto-created per user; existing projects are adopted into it (userId preserved,
nothing becomes team-visible). Team workspaces: create at /workspaces, invite by email+role
(hashed token, 7-day expiry, accept/reject/revoke; copyable link when no email provider is configured).
Project access = direct owner OR active workspace member with project:read (billing_manager excluded).
