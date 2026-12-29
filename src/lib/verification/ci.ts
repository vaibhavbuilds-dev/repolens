export interface CiCheck {
  githubCheckId: string | null;
  githubRunId: string | null;
  name: string;
  workflowName: string | null;
  commitSha: string;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  htmlUrl: string | null;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Reads real GitHub check runs for the exact head SHA. RepoLens never
 * executes untrusted repository code itself; CI evidence comes only from
 * GitHub's own runners.
 */
export async function fetchCiChecks(args: {
  owner: string; repo: string; headSha: string; fetchFn?: FetchFn;
}): Promise<{ status: "available" | "unavailable"; checks: CiCheck[]; reason?: string }> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const fetchFn = args.fetchFn ?? fetch;
  const url = `https://api.github.com/repos/${encodeURIComponent(args.owner)}/${encodeURIComponent(args.repo)}/commits/${encodeURIComponent(args.headSha)}/check-runs?per_page=100`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "RepoLens-Verification",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    return { status: "unavailable", checks: [], reason: "GitHub check-runs request failed or timed out." };
  }
  if (!response.ok) {
    return { status: "unavailable", checks: [], reason: `GitHub returned HTTP ${response.status} for check runs.` };
  }
  const payload = (await response.json().catch(() => null)) as {
    check_runs?: Array<{
      id?: number; name?: string; status?: string; conclusion?: string | null;
      started_at?: string | null; completed_at?: string | null; html_url?: string;
      head_sha?: string; app?: { name?: string }; check_suite?: { id?: number };
    }>;
  } | null;
  const runs = payload?.check_runs ?? [];
  const checks: CiCheck[] = runs
    .filter((run) => !run.head_sha || run.head_sha === args.headSha)
    .map((run) => {
      const started = run.started_at ? Date.parse(run.started_at) : NaN;
      const completed = run.completed_at ? Date.parse(run.completed_at) : NaN;
      return {
        githubCheckId: run.id != null ? String(run.id) : null,
        githubRunId: run.check_suite?.id != null ? String(run.check_suite.id) : null,
        name: run.name ?? "check",
        workflowName: run.app?.name ?? null,
        commitSha: args.headSha,
        status: run.status ?? "unknown",
        conclusion: run.conclusion ?? null,
        startedAt: run.started_at ?? null,
        completedAt: run.completed_at ?? null,
        durationMs: Number.isFinite(started) && Number.isFinite(completed) ? Math.max(0, completed - started) : null,
        htmlUrl: run.html_url ?? null,
      };
    });
  return { status: "available", checks };
}
