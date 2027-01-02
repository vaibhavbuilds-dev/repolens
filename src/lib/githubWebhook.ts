import { createHmac, createSign, timingSafeEqual } from "node:crypto";

/** Verify GitHub webhook HMAC-SHA256 signature (x-hub-signature-256). */
export function verifyGitHubSignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PullRequestEvent {
  action?: string;
  installation?: { id?: number };
  repository?: { name?: string; owner?: { login?: string }; full_name?: string };
  pull_request?: { number?: number; title?: string; state?: string; html_url?: string;
    base?: { ref?: string; sha?: string }; head?: { ref?: string; sha?: string } };
}

export const PR_ACTIONS = new Set(["opened", "synchronize", "reopened", "ready_for_review"]);

export function buildPrComment(input: { projectName: string; prNumber: number; changedFiles: string[]; impactedFiles: string[]; projectUrl: string }): string {
  const changed = input.changedFiles.slice(0, 30).map((f) => "- " + f).join("\n") || "- (none reported)";
  const impacted = input.impactedFiles.slice(0, 30).map((f) => "- " + f).join("\n") || "- No indexed dependents found for these files.";
  return [
    "## RepoLens impact check",
    "",
    "Project **" + input.projectName + "** · PR #" + input.prNumber,
    "",
    "### Changed files (" + input.changedFiles.length + ")", changed, "",
    "### Indexed files that depend on them (" + input.impactedFiles.length + ")", impacted, "",
    "Full blast-radius graph: " + input.projectUrl,
    "",
    "_Static analysis only — RepoLens never executes your code. This is a neutral check, not a pass/fail gate._",
  ].join("\n");
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** GitHub App JWT (RS256). Requires GITHUB_APP_ID + GITHUB_APP_PRIVATE_KEY
 *  env vars set by the owner; returns null when not configured. */
export function gitHubAppJwt(nowSeconds = Math.floor(Date.now() / 1000)): string | null {
  const appId = process.env.GITHUB_APP_ID?.trim();
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY?.split("\\n").join("\n").trim();
  if (!appId || !privateKey) return null;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: appId }));
  const signer = createSign("RSA-SHA256");
  signer.update(header + "." + payload);
  const signature = signer.sign(privateKey).toString("base64url");
  return header + "." + payload + "." + signature;
}

export async function gitHubInstallationToken(installationId: number): Promise<string | null> {
  const jwt = gitHubAppJwt();
  if (!jwt) return null;
  const res = await fetch("https://api.github.com/app/installations/" + installationId + "/access_tokens", {
    method: "POST",
    headers: { Authorization: "Bearer " + jwt, Accept: "application/vnd.github+json", "User-Agent": "RepoLens/1.0" },
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { token?: string } | null;
  return data?.token ?? null;
}

export async function gitHubApi(token: string, path: string, init?: RequestInit): Promise<Response | null> {
  return fetch("https://api.github.com" + path, {
    ...init,
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "RepoLens/1.0", "Content-Type": "application/json", ...(init?.headers ?? {}) },
  }).catch(() => null);
}
