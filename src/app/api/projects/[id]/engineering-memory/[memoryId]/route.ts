import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireProjectAccess } from "@/lib/authz";
import { canTransition } from "@/lib/engineeringMemory/search";

const PatchSchema = z.object({
  action: z.enum([
    "submit_review", "accept", "reject", "repropose", "deprecate",
    "mark_stale", "revalidate", "supersede", "edit",
  ]).optional(),
  // Legacy status field, validated through the same transition rules.
  status: z.enum(["proposed", "under_review", "accepted", "rejected", "superseded", "deprecated"]).optional(),
  supersededById: z.string().max(100).optional(),
  reason: z.string().max(1000).optional(),
  title: z.string().trim().min(1).max(180).optional(),
  description: z.string().trim().min(1).max(8000).optional(),
  reasoning: z.string().max(8000).optional(),
});

const ACTION_TARGET: Record<string, string> = {
  submit_review: "under_review",
  accept: "accepted",
  reject: "rejected",
  repropose: "proposed",
  deprecate: "deprecated",
  supersede: "superseded",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> }
) {
  const { id, memoryId } = await context.params;
  const access = await requireProjectAccess(id);
  if (!access.ok) return access.response;
  const memory = await prisma.engineeringMemory.findFirst({
    where: { id: memoryId, projectId: id },
    include: { events: { orderBy: { createdAt: "asc" }, take: 200 } },
  });
  if (!memory) return NextResponse.json({ error: { code: "MEMORY_NOT_FOUND", message: "Engineering memory not found." } }, { status: 404 });
  return NextResponse.json({
    memory: {
      ...memory,
      evidence: JSON.parse(memory.evidenceJson),
      filePaths: JSON.parse(memory.filePathsJson),
      symbols: JSON.parse(memory.symbolsJson),
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> }
) {
  const { id, memoryId } = await context.params;
  const access = await requireProjectAccess(id, "memory:approve");
  if (!access.ok) return access.response;
  const existing = await prisma.engineeringMemory.findFirst({ where: { id: memoryId, projectId: id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: { code: "MEMORY_NOT_FOUND", message: "Engineering memory not found." } }, { status: 404 });
  }
  const parsed = PatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "INVALID_MEMORY_UPDATE", message: "Invalid memory update." } }, { status: 400 });
  }
  const body = parsed.data;
  const targetStatus = body.action ? ACTION_TARGET[body.action] : body.status;

  if (targetStatus && targetStatus !== existing.status && !canTransition(existing.status, targetStatus)) {
    return NextResponse.json(
      { error: { code: "INVALID_TRANSITION", message: `Cannot move memory from ${existing.status} to ${targetStatus}.` } },
      { status: 409 }
    );
  }
  if (body.action === "supersede") {
    if (!body.supersededById || body.supersededById === memoryId) {
      return NextResponse.json({ error: { code: "SUPERSEDING_MEMORY_REQUIRED", message: "Provide the newer memory that supersedes this one." } }, { status: 400 });
    }
    const newer = await prisma.engineeringMemory.findFirst({
      where: { id: body.supersededById, projectId: id, deletedAt: null },
      select: { id: true, status: true },
    });
    if (!newer) return NextResponse.json({ error: { code: "MEMORY_NOT_FOUND", message: "Superseding memory not found in this project." } }, { status: 404 });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const data: Record<string, unknown> = { version: { increment: 1 } };
    if (targetStatus) data.status = targetStatus;
    if (targetStatus === "accepted") {
      data.reviewerId = access.user.id;
      data.verifiedAt = new Date();
      data.stale = false;
      data.staleStatus = "current";
      data.staleReason = null;
    }
    if (body.action === "mark_stale") {
      data.stale = true;
      data.staleStatus = "possibly_stale";
      data.staleReason = body.reason ?? "Marked possibly stale by reviewer.";
    }
    if (body.action === "revalidate") {
      data.stale = false;
      data.staleStatus = "current";
      data.staleReason = null;
      data.verifiedAt = new Date();
      data.reviewerId = access.user.id;
    }
    if (body.action === "supersede" && body.supersededById) {
      data.supersededById = body.supersededById;
      await tx.engineeringMemory.update({
        where: { id: body.supersededById },
        data: { supersedesId: memoryId },
      });
    }
    if (body.title) data.title = body.title;
    if (body.description) data.description = body.description;
    if (body.reasoning !== undefined) data.reasoning = body.reasoning;

    const memory = await tx.engineeringMemory.update({ where: { id: memoryId }, data });
    await tx.engineeringMemoryEvent.create({
      data: {
        memoryId, projectId: id, actorId: access.user.id,
        eventType: body.action ?? (targetStatus ? `status:${targetStatus}` : "edited"),
        previousJson: JSON.stringify({ status: existing.status, title: existing.title, staleStatus: existing.staleStatus }),
        nextJson: JSON.stringify({ status: memory.status, title: memory.title, staleStatus: memory.staleStatus }),
        reason: body.reason ?? null,
      },
    });
    return memory;
  });

  return NextResponse.json({
    memory: {
      ...updated,
      evidence: JSON.parse(updated.evidenceJson),
      filePaths: JSON.parse(updated.filePathsJson),
      symbols: JSON.parse(updated.symbolsJson),
    },
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; memoryId: string }> }
) {
  const { id, memoryId } = await context.params;
  const access = await requireProjectAccess(id, "memory:approve");
  if (!access.ok) return access.response;
  const existing = await prisma.engineeringMemory.findFirst({
    where: { id: memoryId, projectId: id, deletedAt: null }, select: { id: true, status: true },
  });
  if (!existing) return NextResponse.json({ error: { code: "MEMORY_NOT_FOUND", message: "Engineering memory not found." } }, { status: 404 });
  // Soft delete: accepted decisions keep their audit history.
  await prisma.$transaction(async (tx) => {
    await tx.engineeringMemory.update({ where: { id: memoryId }, data: { deletedAt: new Date() } });
    await tx.engineeringMemoryEvent.create({
      data: { memoryId, projectId: id, actorId: access.user.id, eventType: "archived",
        previousJson: JSON.stringify({ status: existing.status }) },
    });
  });
  return NextResponse.json({ success: true, archived: true });
}
