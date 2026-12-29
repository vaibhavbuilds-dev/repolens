import type { DepRecord } from "./engine";
const OSV_ECOSYSTEM: Record<string, string> = { npm: "npm", PyPI: "PyPI", Maven: "Maven", Go: "Go", "crates.io": "crates.io", NuGet: "NuGet" };
export const OSV_BATCH_SIZE = 500;
type OsvResult = { vulns?: { id: string; summary?: string }[] };
/** Chunked OSV querybatch: ALL eligible deps are queried in batches of 500 and
 *  results map back to the exact dependency. Any batch failure (incl. timeout
 *  while reading the body) returns null => provider_failed, never clean. */
export async function queryOsv(deps: DepRecord[], fetchFn: typeof fetch = fetch): Promise<OsvResult[] | null> {
  const eligibleIdx = deps.map((d, i) => ({ d, i })).filter(({ d }) => d.resolvedVersion && OSV_ECOSYSTEM[d.ecosystem]);
  const out: OsvResult[] = deps.map(() => ({}));
  if (!eligibleIdx.length) return out;
  for (let start = 0; start < eligibleIdx.length; start += OSV_BATCH_SIZE) {
    const batch = eligibleIdx.slice(start, start + OSV_BATCH_SIZE);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetchFn("https://api.osv.dev/v1/querybatch", {
          method: "POST", headers: { "content-type": "application/json" }, signal: controller.signal,
          body: JSON.stringify({ queries: batch.map(({ d }) => ({ package: { name: d.packageName, ecosystem: OSV_ECOSYSTEM[d.ecosystem] }, version: d.resolvedVersion })) }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { results?: OsvResult[] };
        if (!Array.isArray(data.results) || data.results.length !== batch.length) return null;
        batch.forEach(({ i }, j) => { out[i] = data.results![j] ?? {}; });
      } finally { clearTimeout(timer); } // cleared only after body read+parse
    } catch { return null; }
  }
  return out;
}
