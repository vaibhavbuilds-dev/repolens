import { createHash } from "node:crypto";

export type SnapshotKind = "base" | "head";
export type SnapshotStatus =
  | "retrieved" | "not_applicable" | "missing" | "binary" | "oversized"
  | "unsupported" | "rate_limited" | "timeout" | "forbidden" | "error";

export interface SourceSnapshot {
  path: string;
  previousPath: string | null;
  kind: SnapshotKind;
  commitSha: string;
  blobSha: string | null;
  content: string | null;
  contentHash: string | null;
  byteCount: number;
  language: string | null;
  status: SnapshotStatus;
  reason: string | null;
  retrievedAt: string;
}

export interface ChangedFileRef {
  path: string;
  previousPath?: string | null;
  status: string;
}

export const SNAPSHOT_LIMIT_BYTES = 200_000;
export const SUPPORTED_EXTENSIONS = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs|py|java)$/i;

export function languageForPath(path: string): string | null {
  if (/\.(ts|tsx|mts|cts)$/i.test(path)) return "typescript";
  if (/\.(js|jsx|mjs|cjs)$/i.test(path)) return "javascript";
  if (/\.py$/i.test(path)) return "python";
  if (/\.java$/i.test(path)) return "java";
  return null;
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

function githubHeaders(): HeadersInit {
  const token = process.env.GITHUB_TOKEN?.trim();
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "RepoLens-Verification",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

const SHA_RE = /^[0-9a-f]{7,64}$/i;

export async function fetchSnapshot(args: {
  owner: string; repo: string; path: string; previousPath?: string | null;
  kind: SnapshotKind; commitSha: string; fetchFn?: FetchFn; limitBytes?: number;
}): Promise<SourceSnapshot> {
  const base: SourceSnapshot = {
    path: args.path, previousPath: args.previousPath ?? null, kind: args.kind,
    commitSha: args.commitSha, blobSha: null, content: null, contentHash: null,
    byteCount: 0, language: languageForPath(args.path), status: "error",
    reason: null, retrievedAt: new Date().toISOString(),
  };
  if (!SHA_RE.test(args.commitSha)) {
    return { ...base, status: "error", reason: "Snapshot requested without a pinned commit SHA; refusing branch-name fetch." };
  }
  if (!base.language) {
    return { ...base, status: "unsupported", reason: "Unsupported language for AST verification; file counted but not source-verified." };
  }
  const limit = args.limitBytes ?? SNAPSHOT_LIMIT_BYTES;
  const encodedPath = args.path.split("/").map(encodeURIComponent).join("/");
  const url = `https://api.github.com/repos/${encodeURIComponent(args.owner)}/${encodeURIComponent(args.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(args.commitSha)}`;
  const fetchFn = args.fetchFn ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(url, { headers: githubHeaders(), signal: AbortSignal.timeout(12_000), cache: "no-store" });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return { ...base, status: "timeout", reason: "GitHub snapshot request timed out." };
    }
    return { ...base, status: "error", reason: "GitHub snapshot request failed (network)." };
  }
  if (response.status === 404) return { ...base, status: "missing", reason: `Not found at commit ${args.commitSha.slice(0, 12)}.` };
  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    return remaining === "0" || response.status === 429
      ? { ...base, status: "rate_limited", reason: "GitHub API rate limit reached; configure GITHUB_TOKEN and retry." }
      : { ...base, status: "forbidden", reason: "GitHub refused access (permission). Private repositories need a token with access." };
  }
  if (!response.ok) return { ...base, status: "error", reason: `GitHub returned HTTP ${response.status}.` };

  const payload = (await response.json().catch(() => null)) as
    | { content?: string; encoding?: string; size?: number; sha?: string; type?: string }
    | null;
  if (!payload || payload.type !== "file") {
    return { ...base, status: "missing", reason: "GitHub did not return a file at that path/commit." };
  }
  const size = payload.size ?? 0;
  if (size > limit) {
    return { ...base, blobSha: payload.sha ?? null, byteCount: size, status: "oversized",
      reason: `File is ${Math.round(size / 1024)} KB, over the ${Math.round(limit / 1024)} KB snapshot limit.` };
  }
  if (payload.encoding !== "base64" || typeof payload.content !== "string") {
    return { ...base, blobSha: payload.sha ?? null, byteCount: size, status: "binary",
      reason: "GitHub did not return readable text (binary or too large for contents API)." };
  }
  const buffer = Buffer.from(payload.content.replace(/\n/g, ""), "base64");
  if (buffer.includes(0)) {
    return { ...base, blobSha: payload.sha ?? null, byteCount: buffer.length, status: "binary",
      reason: "File contains NUL bytes; treated as binary and not source-verified." };
  }
  const content = buffer.toString("utf8");
  return {
    ...base, blobSha: payload.sha ?? null, content, byteCount: buffer.length,
    contentHash: createHash("sha256").update(buffer).digest("hex"),
    status: "retrieved", reason: null,
  };
}

export function verifySnapshotHash(snapshot: SourceSnapshot): boolean {
  if (snapshot.status !== "retrieved" || snapshot.content === null || !snapshot.contentHash) return false;
  return createHash("sha256").update(Buffer.from(snapshot.content, "utf8")).digest("hex") === snapshot.contentHash;
}

export async function fetchRevisionSnapshots(args: {
  owner: string; repo: string; files: ChangedFileRef[];
  mergeBaseSha: string; headSha: string; fetchFn?: FetchFn;
  concurrency?: number; maxFiles?: number;
}): Promise<SourceSnapshot[]> {
  const maxFiles = args.maxFiles ?? 60;
  const eligible = args.files.filter((f) => SUPPORTED_EXTENSIONS.test(f.path));
  const jobs: Array<() => Promise<SourceSnapshot>> = [];
  for (const file of eligible.slice(0, maxFiles)) {
    if (file.status !== "added") {
      jobs.push(() => fetchSnapshot({
        owner: args.owner, repo: args.repo,
        path: file.previousPath ?? file.path, previousPath: file.previousPath ?? null,
        kind: "base", commitSha: args.mergeBaseSha, fetchFn: args.fetchFn,
      }));
    } else {
      jobs.push(async () => ({
        path: file.path, previousPath: null, kind: "base" as const, commitSha: args.mergeBaseSha,
        blobSha: null, content: null, contentHash: null, byteCount: 0,
        language: languageForPath(file.path), status: "not_applicable" as const,
        reason: "Added file has no base snapshot.", retrievedAt: new Date().toISOString(),
      }));
    }
    if (file.status !== "removed") {
      jobs.push(() => fetchSnapshot({
        owner: args.owner, repo: args.repo, path: file.path,
        previousPath: file.previousPath ?? null,
        kind: "head", commitSha: args.headSha, fetchFn: args.fetchFn,
      }));
    } else {
      jobs.push(async () => ({
        path: file.path, previousPath: file.previousPath ?? null, kind: "head" as const, commitSha: args.headSha,
        blobSha: null, content: null, contentHash: null, byteCount: 0,
        language: languageForPath(file.path), status: "not_applicable" as const,
        reason: "Removed file has no head snapshot.", retrievedAt: new Date().toISOString(),
      }));
    }
  }
  const results = new Array<SourceSnapshot>(jobs.length);
  let next = 0;
  const concurrency = Math.max(1, Math.min(args.concurrency ?? 3, 5));
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= jobs.length) return;
      results[index] = await jobs[index]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length || 1) }, () => worker()));
  return results;
}
