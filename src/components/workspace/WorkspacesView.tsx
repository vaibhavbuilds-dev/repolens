"use client";
import { useCallback, useEffect, useState } from "react";
type Workspace = { id: string; name: string; type: string; role: string; projectCount: number; memberCount: number; plan: string; subscriptionStatus: string };
export default function WorkspacesView() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [name, setName] = useState("");
  const [projects, setProjects] = useState<{ id: string; name: string; workspaceId: string | null }[]>([]);
  const [moveProject, setMoveProject] = useState(""); const [moveTarget, setMoveTarget] = useState(""); const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await fetch("/api/workspaces"); const data = await res.json().catch(() => ({}));
    if (res.ok) setWorkspaces(data.workspaces ?? []); else setError(data?.error?.message ?? "Could not load workspaces.");
    const pres = await fetch("/api/projects?take=100"); const pdata = await pres.json().catch(() => ({}));
    if (pres.ok) setProjects(pdata.projects ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  async function create() {
    const res = await fetch("/api/workspaces", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data?.error?.message ?? "Could not create workspace."); return; }
    setName(""); load();
  }
  async function move() {
    setError(null); setNotice(null);
    const res = await fetch(`/api/projects/${moveProject}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspaceId: moveTarget }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data?.error?.message ?? "Could not move project."); return; }
    setNotice("Project moved."); load();
  }
  return <main style={{ maxWidth: 900, margin: "0 auto", padding: 24 }}>
    <h1 style={{ fontSize: 28, fontWeight: 700 }}>Workspaces</h1>
    <p style={{ opacity: 0.75 }}>Personal workspace holds your existing private projects. Team workspaces share projects with invited members by role.</p>
    {error && <p role="alert" style={{ color: "#f87171" }}>{error}</p>}
    <div style={{ display: "grid", gap: 12, margin: "20px 0" }}>
      {workspaces.map((w) => <a key={w.id} href={`/workspaces/${w.id}`} style={{ border: "1px solid rgba(128,128,128,.3)", borderRadius: 16, padding: 16, color: "inherit", textDecoration: "none" }}>
        <strong>{w.name}</strong> <span style={{ opacity: 0.7 }}>· {w.type} · you are {w.role} · plan {w.plan} ({w.subscriptionStatus}) · {w.projectCount} projects · {w.memberCount} members</span>
      </a>)}
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <input aria-label="Team workspace name" placeholder="New team workspace name" value={name} onChange={(e) => setName(e.target.value)}
        style={{ padding: "10px 14px", borderRadius: 999, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit" }} />
      <button onClick={create} disabled={!name.trim()} style={{ background: "#2563eb", color: "#fff", padding: "10px 18px", borderRadius: 999, fontWeight: 600 }}>Create team workspace</button>
      <a href="/pricing" style={{ padding: "10px 18px", fontWeight: 600 }}>View pricing</a>
    </div>
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700 }}>Move a project</h2>
      <p style={{ opacity: 0.75 }}>You need manage permission on the project and create permission in the destination workspace.</p>
      {notice && <p role="status" style={{ color: "#4ade80" }}>{notice}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select aria-label="Project to move" value={moveProject} onChange={(e) => setMoveProject(e.target.value)} style={{ padding: "10px 14px", borderRadius: 999, background: "transparent", color: "inherit" }}>
          <option value="">Choose project…</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label="Destination workspace" value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} style={{ padding: "10px 14px", borderRadius: 999, background: "transparent", color: "inherit" }}>
          <option value="">Destination workspace…</option>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button onClick={move} disabled={!moveProject || !moveTarget} style={{ background: "#2563eb", color: "#fff", padding: "10px 18px", borderRadius: 999, fontWeight: 600 }}>Move project</button>
      </div>
    </section>
  </main>;
}
