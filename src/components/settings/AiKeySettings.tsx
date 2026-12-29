"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

interface Status {
  configured: boolean;
  maskedKey: string | null;
  encryptionAvailable: boolean;
  updatedAt: string | null;
}

export default function AiKeySettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [key, setKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/settings/ai-key");
    if (res.ok) setStatus(await res.json());
  }
  useEffect(() => { load(); }, []);

  async function act(fn: () => Promise<Response>, okText?: string) {
    setBusy(true); setMessage(null);
    try {
      const res = await fn();
      const data = await res.json().catch(() => null);
      if (!res.ok) setMessage(data?.error?.message ?? "Something went wrong. Try again.");
      else if (data?.message) setMessage(data.message);
      else { setStatus(data); if (okText) setMessage(okText); }
    } catch {
      setMessage("Network error. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 20px" }}>
      <Link href="/dashboard">← Dashboard</Link>
      <h1>Settings — Your Gemini API key</h1>
      <p>
        RepoLens AI (Ask, Explain, Verification review) runs on <strong>your own</strong> free
        Gemini key, so your quota is yours and nobody else spends it. Without a key, RepoLens
        stays in honest Static Mode.
      </p>
      <ol>
        <li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio → API keys</a> and create a free key.</li>
        <li>Paste it below, test it, then save.</li>
      </ol>

      {status && !status.encryptionAvailable && (
        <p role="alert">Key storage is not configured on this server yet, so keys cannot be saved right now. Nothing you paste will be stored.</p>
      )}
      {status?.configured && (
        <p>Saved key: <code>{status.maskedKey}</code>{status.updatedAt ? ` (updated ${new Date(status.updatedAt).toLocaleDateString()})` : ""}</p>
      )}

      <label>
        Gemini API key
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Paste your key — it is never shown again after saving"
          style={{ display: "block", width: "100%", marginTop: 8, padding: 12 }}
        />
      </label>
      <div style={{ display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
        <button disabled={busy || !key} onClick={() => act(() => fetch("/api/settings/ai-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: key }) }))}>
          Test key
        </button>
        <button disabled={busy || !key} onClick={() => act(async () => {
          const res = await fetch("/api/settings/ai-key", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: key }) });
          if (res.ok) setKey("");
          return res;
        }, "Saved. AI answers will now use your own Gemini quota.")}>
          {status?.configured ? "Replace key" : "Save key"}
        </button>
        {status?.configured && (
          <>
            <button disabled={busy} onClick={() => act(() => fetch("/api/settings/ai-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }))}>
              Test saved key
            </button>
            <button disabled={busy} onClick={() => act(() => fetch("/api/settings/ai-key", { method: "DELETE" }), "Key deleted. AI is back to Static Mode.")}>
              Remove key
            </button>
          </>
        )}
      </div>
      {message && <p role="status" style={{ marginTop: 16 }}>{message}</p>}

      <h2 style={{ marginTop: 40 }}>Privacy</h2>
      <ul>
        <li>Your key is encrypted at rest (AES-256-GCM) and only decrypted on the server for your own AI requests.</li>
        <li>It is never shown again after saving (only the last 4 characters), never logged, and never shared with other users or workspaces.</li>
        <li>RepoLens never uses another user's key or a shared server key for your requests.</li>
        <li>You can delete it anytime with Remove key; AI then returns to Static Mode.</li>
        <li>Never send your key in chat, screenshots, or GitHub. Paste it only here.</li>
      </ul>
    </main>
  );
}
