"use client";
import { use, useState } from "react";
export default function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [result, setResult] = useState<string | null>(null);
  async function act(kind: "accept" | "reject") {
    const res = await fetch(`/api/invitations/${token}/${kind}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && kind === "accept") { window.location.href = `/workspaces/${data.workspaceId}`; return; }
    setResult(res.ok ? "Invitation rejected." : data?.error?.message ?? "Something went wrong. Sign in first, then open the link again.");
  }
  return <main style={{ maxWidth: 520, margin: "80px auto", padding: 24, textAlign: "center" }}>
    <h1 style={{ fontSize: 26, fontWeight: 700 }}>Workspace invitation</h1>
    <p style={{ opacity: 0.8 }}>You were invited to join a RepoLens team workspace. Accepting grants the role chosen by the inviter.</p>
    {result && <p role="alert">{result}</p>}
    <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 16 }}>
      <button onClick={() => act("accept")} style={{ background: "#2563eb", color: "#fff", padding: "10px 20px", borderRadius: 999, fontWeight: 600 }}>Accept invitation</button>
      <button onClick={() => act("reject")} style={{ padding: "10px 20px", borderRadius: 999 }}>Reject</button>
    </div>
  </main>;
}
