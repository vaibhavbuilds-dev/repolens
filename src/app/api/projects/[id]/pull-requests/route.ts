import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { errorToResponse } from "@/lib/apiHelpers";
import { requireProjectAccess } from "@/lib/authz";

export const runtime = "nodejs";
export const maxDuration = 30;

type GitHubPullRequestListItem = {
  number: number;
  title: string;
  state: string;
  draft?: boolean;
  html_url?: string;
  created_at?: string;
  updated_at?: string;
  user?: { login?: string } | null;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
};

/** List real pull requests for the project's GitHub repository (read-only). */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id);
    if (!access.ok) return access.response;

    const url = new URL(req.url);
    const stateParam = url.searchParams.get("state") ?? "open";
    const state = ["open", "closed", "all"].includes(stateParam) ? stateParam : "open";

    const project = await prisma.project.findUnique({
      where: { id },
      select: { owner: true, repoName: true },
    });
    if (!project?.owner || !project.repoName) {
      return NextResponse.json(
        { error: { code: "GITHUB_REPOSITORY_REQUIRED", message: "This project is not linked to a GitHub repository." } },
        { status: 400 }
      );
    }

    const token = process.env.GITHUB_TOKEN?.trim();
    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.repoName)}/pulls?state=${state}&per_page=50&sort=updated&direction=desc`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "RepoLens-PR-Impact",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      }
    );
    if (!response.ok) {
      const status = response.status === 404 ? 404 : response.status === 403 || response.status === 429 ? 429 : 502;
      return NextResponse.json(
        {
          error: {
            code: status === 429 ? "GITHUB_RATE_LIMIT" : "GITHUB_REQUEST_FAILED",
            message: status === 429
              ? "GitHub API rate limit or permission restriction. Configure GITHUB_TOKEN and retry."
              : `GitHub returned HTTP ${response.status} while listing pull requests.`,
          },
        },
        { status }
      );
    }
    const items = (await response.json()) as GitHubPullRequestListItem[];
    return NextResponse.json({
      pullRequests: items.map((pr) => ({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        draft: Boolean(pr.draft),
        author: pr.user?.login ?? null,
        htmlUrl: pr.html_url ?? null,
        createdAt: pr.created_at ?? null,
        updatedAt: pr.updated_at ?? null,
        baseRef: pr.base.ref,
        headRef: pr.head.ref,
      })),
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
