/** Pure audit payload builder. Secret-like metadata keys are stripped. */
export function auditData(workspaceId: string, actorId: string | null, action: string,
  targetType = "", targetId: string | null = null, metadata: Record<string, unknown> = {}) {
  const safe = Object.fromEntries(Object.entries(metadata).filter(([k]) => !/token|secret|password|key/i.test(k)));
  return { workspaceId, actorId, action, targetType, targetId, metadataJson: JSON.stringify(safe) };
}
