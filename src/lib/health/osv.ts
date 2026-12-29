import type { DepRecord } from "./engine";
const OSV_ECOSYSTEM: Record<string, string> = { npm: "npm", PyPI: "PyPI", Maven: "Maven", Go: "Go", "crates.io": "crates.io", NuGet: "NuGet" };
/** Batch OSV query. Returns null on any provider failure (caller marks provider_failed, never zero vulns). */
export async function queryOsv(deps: DepRecord[], fetchFn: typeof fetch = fetch): Promise<{ vulns?: { id: string; summary?: string }[] }[] | null> {
  const eligible = deps.filter((d) => d.resolvedVersion && OSV_ECOSYSTEM[d.ecosystem]);
  if (!eligible.length) return deps.map(() => ({}));
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetchFn("https://api.osv.dev/v1/querybatch", {
      method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ queries: eligible.slice(0, 500).map((d) => ({ package: { name: d.packageName, ecosystem: OSV_ECOSYSTEM[d.ecosystem] }, version: d.resolvedVersion })) }),
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: { vulns?: { id: string; summary?: string }[] }[] };
    if (!Array.isArray(data.results)) return null;
    // Re-align to full deps array order.
    const out: { vulns?: { id: string; summary?: string }[] }[] = deps.map(() => ({}));
    let i = 0;
    deps.forEach((d, idx) => { if (d.resolvedVersion && OSV_ECOSYSTEM[d.ecosystem]) { out[idx] = data.results?.[i] ?? {}; i++; } });
    return out;
  } catch { return null; }
}
