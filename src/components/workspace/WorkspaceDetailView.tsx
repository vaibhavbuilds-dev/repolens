"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
type Member = { id: string; role: string; createdAt: string; user: { name: string | null; email: string | null; githubLogin: string } };
type Invite = { id: string; email: string; role: string; expiresAt: string };
type Billing = { stripeConfigured: boolean; plan: string; limits: Record<string, number>; subscription: { status: string } | null; invoices: { id: string; status: string; amountPaid: number; currency: string; hostedInvoiceUrl: string | null }[]; usage: Record<string, number>; seatsUsed: number; projects: number; seats?: { limit: number; used: number; pending: number; available: number }; plans: { key: string; name: string; perSeat: boolean; limits: Record<string, number>; displayPrice: { monthly: string | null }; purchasable: { monthly: boolean } }[] };
export default function WorkspaceDetailView({ workspaceId }: { workspaceId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invite[]>([]);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [email, setEmail] = useState(""); const [role, setRole] = useState("viewer");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [audit, setAudit] = useState<{ id: string; action: string; createdAt: string; actor: { githubLogin: string } | null }[]>([]);
  const load = useCallback(async () => {
    const [m, b] = await Promise.all([
      fetch(`/api/workspaces/${workspaceId}/members`).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/workspaces/${workspaceId}/billing`).then((r) => r.json()).catch(() => ({})),
    ]);
    setMembers(m.members ?? []); setInvitations(m.invitations ?? []);
    const a = await fetch(`/api/workspaces/${workspaceId}/audit`).then((r) => r.json()).catch(() => ({}));
    setAudit(a.events ?? []);
    if (!b.error) setBilling(b);
  }, [workspaceId]);
  useEffect(() => { load(); }, [load]);
  async function invite() {
    setError(null);
    const res = await fetch(`/api/workspaces/${workspaceId}/invitations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data?.error?.message ?? "Invite failed."); return; }
    setInviteLink(data.inviteLink ?? null);
    setMessage(data.delivery?.sent ? "Invitation email sent." : "No email provider configured — copy the invite link below and send it yourself.");
    setEmail(""); load();
  }
  async function memberAction(memberId: string, body: object) {
    const res = await fetch(`/api/workspaces/${workspaceId}/members`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ memberId, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data?.error?.message ?? "Member update failed."); else load();
  }
  async function checkout(planKey: string) {
    const res = await fetch(`/api/workspaces/${workspaceId}/billing/checkout`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ planKey, interval: "monthly", seats: Math.max(1, members.length) }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.checkoutUrl) window.location.href = data.checkoutUrl;
    else setError(data?.error?.message ?? "Checkout unavailable.");
  }
  async function portal() {
    const res = await fetch(`/api/workspaces/${workspaceId}/billing/portal`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.portalUrl) window.location.href = data.portalUrl;
    else setError(data?.error?.message ?? "Billing portal unavailable.");
  }
  return <main style={{ maxWidth: 1000, margin: "0 auto", padding: 24 }}>
    <Link href="/workspaces">← All workspaces</Link>
    <h1 style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>Team &amp; Billing</h1>
    {error && <p role="alert" style={{ color: "#f87171" }}>{error}</p>}
    {message && <p style={{ color: "#4ade80" }}>{message}</p>}
    <section aria-label="Members" style={{ marginTop: 20 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700 }}>Members</h2>
      {members.map((m) => <div key={m.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "8px 0", borderBottom: "1px solid rgba(128,128,128,.2)" }}>
        <strong>{m.user.name ?? m.user.githubLogin}</strong><span style={{ opacity: 0.7 }}>{m.user.email ?? `@${m.user.githubLogin}`} · joined {new Date(m.createdAt).toLocaleDateString()}</span>
        <select aria-label={`Role for ${m.user.githubLogin}`} value={m.role} onChange={(e) => memberAction(m.id, { role: e.target.value })} style={input}>
          {["owner","admin","developer","analyst","viewer","billing_manager"].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button onClick={() => { if (confirm("Remove this member?")) memberAction(m.id, { remove: true }); }}>Remove</button>
        {m.role !== "owner" && <button onClick={() => { if (confirm(`Transfer ownership to ${m.user.githubLogin}? You will become admin.`)) memberAction(m.id, { transferOwnership: true }); }}>Transfer ownership</button>}
      </div>)}
      {invitations.map((i) => <p key={i.id} style={{ opacity: 0.75 }}>Pending invite: {i.email} as {i.role} (expires {new Date(i.expiresAt).toLocaleDateString()})</p>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <input aria-label="Invite email" placeholder="teammate@email.com" value={email} onChange={(e) => setEmail(e.target.value)} style={input} />
        <select aria-label="Invite role" value={role} onChange={(e) => setRole(e.target.value)} style={input}>
          {["admin","developer","analyst","viewer","billing_manager"].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <button onClick={invite} disabled={!email.includes("@")} style={primary}>Invite member</button>
      </div>
      {inviteLink && <p style={{ wordBreak: "break-all" }}>Invite link (shown once): <code>{inviteLink}</code></p>}
    </section>
    <section aria-label="Billing" style={{ marginTop: 32 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700 }}>Billing &amp; usage</h2>
      {!billing ? <p style={{ opacity: 0.75 }}>Billing details are visible to workspace owners and billing managers.</p> : <>
        <p>Current plan: <strong>{billing.plan}</strong> · subscription: {billing.subscription?.status ?? "free"} · seats: {billing.seats ? `${billing.seats.used}/${billing.seats.limit} used, ${billing.seats.pending} pending, ${billing.seats.available} available` : billing.seatsUsed} · projects: {billing.projects}</p>
        <p style={{ opacity: 0.85 }}>Usage this month — health scans {billing.usage.health_scan}/{billing.limits.healthScansPerMonth} · verifications {billing.usage.verification}/{billing.limits.verificationRunsPerMonth} · AI reviews {billing.usage.ai_review}/{billing.limits.aiReviewsPerMonth}</p>
        {!billing.stripeConfigured && <p style={{ color: "#facc15" }}>Billing is not configured yet — the owner must add Stripe keys and price IDs (docs/STRIPE_SETUP.md). No charges can be made until then; all free features keep working.</p>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12, marginTop: 12 }}>
          {billing.plans.map((p) => <div key={p.key} style={card}>
            <strong>{p.name}</strong>{p.perSeat ? " (per seat)" : ""}
            <div style={{ opacity: 0.8 }}>{p.displayPrice.monthly ?? "Price not configured"}{p.displayPrice.monthly && p.key !== "free" ? " / month" : ""}</div>
            <div style={{ opacity: 0.7, fontSize: 13 }}>{p.limits.repositories} repositories · {p.limits.members} members · {p.limits.healthScansPerMonth} health scans/mo</div>
            {p.key !== "free" && <button onClick={() => checkout(p.key)} disabled={!billing.stripeConfigured || !p.purchasable.monthly} style={{ ...primary, marginTop: 10, opacity: billing.stripeConfigured && p.purchasable.monthly ? 1 : 0.5 }}>
              {billing.stripeConfigured && p.purchasable.monthly ? `Upgrade to ${p.name}` : "Not configured"}</button>}
          </div>)}
        </div>
        <button onClick={portal} style={{ ...primary, marginTop: 14 }}>Manage billing (Stripe portal)</button>
        {billing.invoices.length > 0 && <><h3 style={{ fontWeight: 700, marginTop: 16 }}>Invoices</h3>
          {billing.invoices.map((inv) => <p key={inv.id}>{inv.status} · {(inv.amountPaid / 100).toFixed(2)} {inv.currency.toUpperCase()} {inv.hostedInvoiceUrl && <a href={inv.hostedInvoiceUrl}>view</a>}</p>)}</>}
      </>}
    </section>
    {audit.length > 0 && <section aria-label="Audit history" style={{ marginTop: 32 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700 }}>Audit history</h2>
      {audit.slice(0, 30).map((e) => <p key={e.id} style={{ opacity: 0.85 }}>{new Date(e.createdAt).toLocaleString()} · {e.action} · by {e.actor?.githubLogin ?? "system"}</p>)}
    </section>}
  </main>;
}
const input: React.CSSProperties = { padding: "9px 13px", borderRadius: 999, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit" };
const primary: React.CSSProperties = { background: "#2563eb", color: "#fff", padding: "10px 18px", borderRadius: 999, fontWeight: 600 };
const card: React.CSSProperties = { border: "1px solid rgba(128,128,128,.3)", borderRadius: 16, padding: 16 };
