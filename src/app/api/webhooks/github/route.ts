import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  buildPrComment, gitHubApi, gitHubInstallationToken, PR_ACTIONS,
  verifyGitHubSignature, type PullRequestEvent,
} from "@/lib/githubWebhook";

/**
 * GitHub pull_request webhook.
 * - HMAC signature verified with GITHUB_WEBHOOK_SECRET (env only).
 * - Delivery id recorded once (idempotent; GitHub retries are acked).
 * - Finds the imported RepoLens project for owner/repo, records the PR,
 *   computes changed files + indexed dependents, and posts a PR comment
 *   plus a neutral check run using a GitHub App installation token
 *   (GITHUB_APP_ID + GITHUB_APP_PRIVATE_KEY env). Without the App
 *   configured, the event is recorded and honestly reported as
 *   comment_skipped_not_configured — never fake success.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyGitHubSignature(raw, req.headers.get("x-hub-signature-256"), secret))
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  const eventType = req.headers.get("x-github-event") ?? "";
  const deliveryId = req.headers.get("x-github-delivery") ?? "";
  if (!deliveryId) return NextResponse.json({ error: "Missing delivery id" }, { status: 400 });
  if (eventType === "ping") return NextResponse.json({ ok: true, pong: true });
  if (eventType !== "pull_request") return NextResponse.json({ ok: true, ignored: eventType });

  let event: PullRequestEvent;
  try { event = JSON.parse(raw) as PullRequestEvent; } catch {
    return NextResponse.json({ error: "Malformed JSON" }, { status: 400 });
  }
  if (!event.action || !PR_ACTIONS.has(event.action))
    return NextResponse.json({ ok: true, ignored: event.action ?? null });
  const owner = event.repository?.owner?.login;
  const repo = event.repository?.name;
  const pr = event.pull_request;
  if (!owner || !repo || !pr?.number)
    return NextResponse.json({ error: "Malformed pull_request event" }, { status: 400 });

  const providerEventId = `github:${deliveryId}`;
  const existing = await prisma.billingEvent.findUnique({ where: { providerEventId } });
  if (existing?.status === "processed") return NextResponse.json({ ok: true, duplicate: true });

  const project = await prisma.project.findFirst({
    where: { owner, repoName: repo, sourceType: "GITHUB" },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, workspaceId: true },
  });

  await prisma.billingEvent.upsert({
    where: { providerEventId },
    create: { providerEventId, eventType: `github.pull_request.${event.action}`,
      workspaceId: project?.workspaceId ?? null, status: "processing",
      payloadJson: JSON.stringify({ owner, repo, pr: pr.number, action: event.action }) },
    update: { status: "processing", attempts: { increment: 1 } },
  });

  try {
    if (!project) {
      await prisma.billingEvent.update({ where: { providerEventId }, data: { status: "processed", processedAt: new Date() } });
      return NextResponse.json({ ok: true, ignored: "project_not_imported" });
    }
    await prisma.pullRequestRecord.upsert({
      where: { projectId_number: { projectId: project.id, number: pr.number } },
      create: { projectId: project.id, number: pr.number, title: pr.title ?? `PR #${pr.number}`,
        state: pr.state ?? "open", baseRef: pr.base?.ref ?? "main", headRef: pr.head?.ref ?? "" },
      update: { title: pr.title ?? undefined, state: pr.state ?? "open",
        baseRef: pr.base?.ref ?? undefined, headRef: pr.head?.ref ?? undefined },
    });

    const installationId = event.installation?.id;
    const token = installationId ? await gitHubInstallationToken(installationId) : null;
    if (!token) {
      await prisma.billingEvent.update({ where: { providerEventId }, data: { status: "processed", processedAt: new Date() } });
      return NextResponse.json({ ok: true, projectId: project.id, comment: "skipped_github_app_not_configured" });
    }

    const filesRes = await gitHubApi(token, `/repos/${owner}/${repo}/pulls/${pr.number}/files?per_page=100`);
    const filesData = filesRes?.ok ? ((await filesRes.json().catch(() => [])) as Array<{ filename?: string }>) : [];
    const changedFiles = filesData.map((f) => f.filename ?? "").filter(Boolean);

    const deps = changedFiles.length ? await prisma.dependency.findMany({
      where: { projectId: project.id, targetPath: { in: changedFiles } },
      select: { sourcePath: true }, take: 200,
    }) : [];
    const impactedFiles = [...new Set(deps.map((d) => d.sourcePath))].filter((p) => !changedFiles.includes(p));

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "https://repolens-gray-chi.vercel.app").replace(/\/$/, "");
    const body = buildPrComment({ projectName: project.name, prNumber: pr.number, changedFiles, impactedFiles,
      projectUrl: `${appUrl}/projects/${project.id}/pull-requests` });
    const commentRes = await gitHubApi(token, `/repos/${owner}/${repo}/issues/${pr.number}/comments`,
      { method: "POST", body: JSON.stringify({ body }) });
    if (pr.head?.sha) {
      await gitHubApi(token, `/repos/${owner}/${repo}/check-runs`, {
        method: "POST",
        body: JSON.stringify({ name: "RepoLens impact", head_sha: pr.head.sha, status: "completed",
          conclusion: "neutral",
          output: { title: "RepoLens impact check",
            summary: `${changedFiles.length} changed file(s), ${impactedFiles.length} indexed dependent file(s). See PR comment.` } }),
      });
    }
    await prisma.billingEvent.update({ where: { providerEventId }, data: { status: "processed", processedAt: new Date() } });
    return NextResponse.json({ ok: true, projectId: project.id,
      comment: commentRes?.ok ? "posted" : "failed", changedFiles: changedFiles.length, impactedFiles: impactedFiles.length });
  } catch (err) {
    await prisma.billingEvent.update({ where: { providerEventId },
      data: { status: "failed", lastError: err instanceof Error ? err.message.slice(0, 300) : "unknown" } }).catch(() => {});
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
