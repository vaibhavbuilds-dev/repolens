"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
type Scan = {
  id: string; status: string; overallScore: number | null; completeness: number; startedAt: string;
  revisionSha: string | null; scoresJson: string; summaryJson: string;
  metrics: { dimension: string; name: string; value: number | null; unit: string; state: string; method: string }[];
  findings: { id: string; status?: string; category: string; severity: string; confidence: string; title: string; description: string; filePath: string | null; startLine: number | null; remediation: string; effortEstimate: string }[];
  dependencies: { id: string; ecosystem: string; packageName: string; resolvedVersion: string | null; advisoryStatus: string; vulnerabilityIdsJson: string; manifestPath: string }[];
  partial?: boolean; scannedFiles?: number; totalFiles?: number;
  gateEvaluations: { id: string; status: string; detailsJson: string; baselineRevision?: string | null; gate: { id: string; name: string; scope: string; enabled: boolean; conditionsJson?: string } }[];
};
const TABS = ["Overview","Issues","Security","Dependencies","Maintainability","Architecture","Testing","Technical Debt","Trends","Quality Gates","Scan History"] as const;
const SEV_COLOR: Record<string, string> = { critical: "#f87171", high: "#fb923c", medium: "#facc15", low: "#60a5fa", info: "#9ca3af" };
export default function HealthView({ projectId }: { projectId: string }) {
  const [scans, setScans] = useState<Scan[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("all");
  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/health/scans`);
    const data = await res.json().catch(() => ({}));
    if (res.ok) setScans(data.scans ?? []); else setError(data?.error?.message ?? "Could not load health scans.");
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  const scan = scans[0];
  const scores = useMemo(() => { try { return JSON.parse(scan?.scoresJson ?? "{}"); } catch { return {}; } }, [scan]);
  const summary = useMemo(() => { try { return JSON.parse(scan?.summaryJson ?? "{}"); } catch { return {}; } }, [scan]);
  async function runScan() {
    setRunning(true); setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/health/scans`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data?.error?.message ?? "Scan failed.");
    } catch { setError("Network error while scanning. The scan may still be running — reload to check."); }
    finally { await load().catch(() => null); setRunning(false); }
  }
  async function findingAction(findingId: string, status: string) {
    const res = await fetch(`/api/projects/${projectId}/health/findings/${findingId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d?.error?.message ?? "Could not update finding."); }
    await load();
  }
  const [gateName, setGateName] = useState(""); const [gateScope, setGateScope] = useState("overall"); const [maxCritical, setMaxCritical] = useState(0); const [maxHigh, setMaxHigh] = useState(5); const [minScore, setMinScore] = useState("");
  async function createGate() {
    const res = await fetch(`/api/projects/${projectId}/health/quality-gates`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: gateName || "Quality gate", scope: gateScope, conditions: { maxCritical, maxHigh, ...(minScore ? { minOverallScore: Number(minScore) } : {}) } }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d?.error?.message ?? "Could not create gate."); }
    setGateName(""); await load();
  }
  async function gateAction(gateId: string, body: object, method = "PATCH") {
    const res = await fetch(`/api/projects/${projectId}/health/quality-gates`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ gateId, ...body }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d?.error?.message ?? "Gate update failed."); }
    await load();
  }
  const findings = (scan?.findings ?? []).filter((f) =>
    (severity === "all" || f.severity === severity) &&
    (tab === "Issues" || tab === "Overview" || f.category === tab.toLowerCase().replace(" ", "_") ||
     (tab === "Technical Debt" && ["technical_debt","maintainability","testing","dependency","documentation","security"].includes(f.category))) &&
    (!search || `${f.title} ${f.filePath ?? ""}`.toLowerCase().includes(search.toLowerCase())));
  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", padding: 24 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Codebase Health</h1>
          <p style={{ opacity: 0.75 }}>{scan ? `Last scan ${new Date(scan.startedAt).toLocaleString()} · revision ${scan.revisionSha?.slice(0, 8) ?? "unpinned (stale index possible)"} · completeness ${scan.completeness}%` : "No health scan yet. Run one to measure this repository."}</p>
        </div>
        <button onClick={runScan} disabled={running} style={{ background: "#2563eb", color: "#fff", padding: "10px 18px", borderRadius: 999, fontWeight: 600 }}>
          {running ? "Scanning…" : "Start health scan"}
        </button>
      </header>
      {error && <p role="alert" style={{ color: "#f87171", marginTop: 12 }}>{error}</p>}
      {scan?.partial && <p role="alert" style={{ color: "#facc15", marginTop: 8 }}>Partial scan: {scan.scannedFiles}/{scan.totalFiles} files scanned (index truncated). Scores and gates treat this as incomplete evidence.</p>}
      {scan && (
        <>
          <section aria-label="Health summary" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, margin: "20px 0" }}>
            <div style={card}><div style={label}>Overall</div><div style={big}>{scan.overallScore ?? "—"}</div><div style={sub}>completeness {scan.completeness}%</div></div>
            {Object.entries(scores as Record<string, { score: number | null; state: string; completeness: number }>).map(([dim, v]) => (
              <div key={dim} style={card}><div style={label}>{dim.replace("_", " ")}</div>
                <div style={big}>{v.score ?? "n/a"}</div><div style={sub}>{v.state.replace("_", " ")} · {v.completeness}% measured</div></div>
            ))}
          </section>
          <nav aria-label="Health sections" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {TABS.map((t) => <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t}
              style={{ padding: "7px 14px", borderRadius: 999, fontWeight: 600, background: tab === t ? "#2563eb" : "transparent", color: tab === t ? "#fff" : "inherit", border: "1px solid rgba(128,128,128,.4)" }}>{t}</button>)}
          </nav>
          {(tab === "Issues" || tab === "Security" || tab === "Maintainability" || tab === "Architecture" || tab === "Technical Debt") && (
            <div style={{ display: "flex", gap: 8, margin: "16px 0", flexWrap: "wrap" }}>
              <input aria-label="Search findings" placeholder="Search findings or files…" value={search} onChange={(e) => setSearch(e.target.value)} style={input} />
              <select aria-label="Severity filter" value={severity} onChange={(e) => setSeverity(e.target.value)} style={input}>
                <option value="all">All severities</option>{Object.keys(SEV_COLOR).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}
          {tab === "Overview" && <section style={{ marginTop: 16 }}>
            <p>{summary.findings ?? 0} findings · {summary.critical ?? 0} critical · {summary.high ?? 0} high · {summary.cycles ?? 0} circular dependencies · vulnerable dependencies: {summary.vulnerableDependencies === null ? "unknown (provider unavailable)" : summary.vulnerableDependencies ?? 0} · coverage: {summary.coverage ? `${summary.coverage.lineCoverage ?? "n/a"}% lines (${summary.coverage.format}, revision ${String(summary.coverage.revisionSha ?? "").slice(0, 8)})` : "unavailable (no matching-revision coverage report)"}</p>
            <p style={{ opacity: 0.8 }}>New since last scan: {summary.newFindings ?? "—"} · Resolved: {summary.resolvedFindings ?? "—"}. Fix critical/high first, then dependency and architecture hotspots.</p>
            <FindingList findings={findings.slice(0, 10)} onAction={findingAction} />
          </section>}
          {(tab === "Issues" || tab === "Security" || tab === "Maintainability" || tab === "Architecture" || tab === "Technical Debt") && <FindingList findings={findings} onAction={findingAction} />}
          {tab === "Dependencies" && <section style={{ marginTop: 16 }}>
            {scan.dependencies.length === 0 ? <p>No supported package manifest found in the index.</p> :
            <table style={table}><thead><tr><th>Package</th><th>Ecosystem</th><th>Version</th><th>Advisory</th><th>Manifest</th></tr></thead>
            <tbody>{scan.dependencies.map((d) => <tr key={d.id}><td>{d.packageName}</td><td>{d.ecosystem}</td><td>{d.resolvedVersion ?? "unresolved"}</td>
              <td>{d.advisoryStatus === "vulnerable" ? `⚠ ${JSON.parse(d.vulnerabilityIdsJson || "[]").join(", ")}` : d.advisoryStatus}</td><td>{d.manifestPath}</td></tr>)}</tbody></table>}
          </section>}
          {tab === "Testing" && <MetricList metrics={scan.metrics.filter((m) => m.dimension === "testing")} note="Discovered tests are not executed tests. Coverage is unavailable without a coverage report — never fabricated." />}
          {tab === "Trends" && <section style={{ marginTop: 16 }}>
            {scans.length < 2 ? <p>Insufficient history — run another scan after changes to see trends. No historical data is invented.</p> :
            <table style={table}><thead><tr><th>Scan</th><th>Overall</th><th>Completeness</th><th>Revision</th></tr></thead>
            <tbody>{[...scans].reverse().map((s) => <tr key={s.id}><td>{new Date(s.startedAt).toLocaleString()}</td><td>{s.overallScore ?? "n/a"}</td><td>{s.completeness}%</td><td>{s.revisionSha?.slice(0, 8) ?? "unpinned"}</td></tr>)}</tbody></table>}
          </section>}
          {tab === "Quality Gates" && <section style={{ marginTop: 16 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
              <input aria-label="Gate name" placeholder="New gate name" value={gateName} onChange={(e) => setGateName(e.target.value)} style={input} />
              <select aria-label="Gate scope" value={gateScope} onChange={(e) => setGateScope(e.target.value)} style={input}>
                <option value="overall">Overall code</option><option value="new_code">New findings vs previous complete scan (paid)</option>
              </select>
              <label>Max critical <input aria-label="Max critical" type="number" min={0} value={maxCritical} onChange={(e) => setMaxCritical(Number(e.target.value))} style={{ ...input, width: 70 }} /></label>
              <label>Max high <input aria-label="Max high" type="number" min={0} value={maxHigh} onChange={(e) => setMaxHigh(Number(e.target.value))} style={{ ...input, width: 70 }} /></label>
              <label>Min score <input aria-label="Min overall score" type="number" min={0} max={100} placeholder="optional" value={minScore} onChange={(e) => setMinScore(e.target.value)} style={{ ...input, width: 90 }} /></label>
              <button onClick={createGate} style={{ background: "#2563eb", color: "#fff", padding: "9px 16px", borderRadius: 999, fontWeight: 600 }}>Create gate</button>
            </div>
            {scan.gateEvaluations.map((g) => <div key={g.id} style={card}><strong>{g.gate.name} ({g.gate.scope}): {g.status}</strong>
              {g.gate.scope === "new_code" && <span style={{ opacity: 0.75 }}> · baseline {g.baselineRevision?.slice(0, 8) ?? "none — insufficient evidence"}</span>}
              <span style={{ marginLeft: 10 }}>
                <button onClick={() => gateAction(g.gate.id, { enabled: !g.gate.enabled })}>{g.gate.enabled ? "Disable" : "Enable"}</button>{" "}
                <button onClick={() => gateAction(g.gate.id, { conditions: { maxCritical, maxHigh, ...(minScore ? { minOverallScore: Number(minScore) } : {}) } })}>Apply thresholds above</button>{" "}
                <button onClick={() => { if (confirm("Delete this gate?")) gateAction(g.gate.id, {}, "DELETE"); }}>Delete</button>
              </span>
              <ul>{(JSON.parse(g.detailsJson || "[]") as { condition: string; actual: unknown; threshold: unknown; passed: boolean | null }[]).map((d, i) => <li key={i}>{d.condition}: actual {String(d.actual)} vs threshold {String(d.threshold)} — {d.passed === null ? "insufficient evidence" : d.passed ? "passed" : "failed"}</li>)}</ul></div>)}
          </section>}
          {tab === "Scan History" && <section style={{ marginTop: 16 }}>
            <table style={table}><thead><tr><th>Started</th><th>Status</th><th>Overall</th><th>Revision</th></tr></thead>
            <tbody>{scans.map((s) => <tr key={s.id}><td>{new Date(s.startedAt).toLocaleString()}</td><td>{s.status}</td><td>{s.overallScore ?? "n/a"}</td><td>{s.revisionSha?.slice(0, 8) ?? "unpinned"}</td></tr>)}</tbody></table>
          </section>}
        </>
      )}
    </main>
  );
}
function FindingList({ findings, onAction }: { findings: Scan["findings"]; onAction?: (id: string, status: string) => void }) {
  if (!findings.length) return <p style={{ marginTop: 16 }}>No findings in this view.</p>;
  return <div style={{ display: "grid", gap: 10, marginTop: 16 }}>{findings.map((f) => (
    <article key={f.id} style={card}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ color: SEV_COLOR[f.severity], fontWeight: 700, textTransform: "uppercase", fontSize: 12 }}>{f.severity}</span>
        <span style={{ opacity: 0.7, fontSize: 12 }}>{f.category} · confidence {f.confidence}</span>
        <strong>{f.title}</strong>
      </div>
      <p style={{ opacity: 0.85, margin: "6px 0" }}>{f.description}</p>
      <p style={{ opacity: 0.7, fontSize: 13 }}>{f.filePath ? `${f.filePath}${f.startLine ? `:${f.startLine}` : ""}` : "repository-wide"} · Fix: {f.remediation} {f.effortEstimate ? `· ${f.effortEstimate}` : ""} · status: {f.status ?? "open"}</p>
      {onAction && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["accepted", "dismissed", "fixed", "reopened"].map((st) => <button key={st} onClick={() => onAction(f.id, st)} style={{ padding: "4px 10px", borderRadius: 999, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit", fontSize: 12 }}>{st}</button>)}
      </div>}
    </article>))}</div>;
}
function MetricList({ metrics, note }: { metrics: Scan["metrics"]; note: string }) {
  return <section style={{ marginTop: 16 }}><p style={{ opacity: 0.8 }}>{note}</p>
    <table style={table}><thead><tr><th>Metric</th><th>Value</th><th>State</th><th>Method</th></tr></thead>
    <tbody>{metrics.map((m, i) => <tr key={i}><td>{m.name}</td><td>{m.value === null ? "unavailable" : `${m.value} ${m.unit}`}</td><td>{m.state}</td><td>{m.method}</td></tr>)}</tbody></table></section>;
}
const card: React.CSSProperties = { border: "1px solid rgba(128,128,128,.3)", borderRadius: 16, padding: 16 };
const label: React.CSSProperties = { textTransform: "capitalize", opacity: 0.7, fontSize: 13, fontWeight: 600 };
const big: React.CSSProperties = { fontSize: 32, fontWeight: 800 };
const sub: React.CSSProperties = { opacity: 0.65, fontSize: 12 };
const input: React.CSSProperties = { padding: "8px 12px", borderRadius: 999, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit" };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", textAlign: "left" };
