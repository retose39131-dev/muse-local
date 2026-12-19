import type { ArtifactDto, ChatMessageDto } from "@muse/shared";

/**
 * Maps each Run's Artifacts to the last assistant message produced by that
 * Run so artifacts render inline beneath the owning response.
 */
export function artifactsByMessage(
  messages: readonly ChatMessageDto[],
  artifacts: readonly ArtifactDto[],
): Map<number, ArtifactDto[]> {
  const lastAssistantForRun = new Map<string, number>();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.runId) continue;
    lastAssistantForRun.set(message.runId, message.id);
  }
  const grouped = new Map<number, ArtifactDto[]>();
  for (const artifact of artifacts) {
    if (!artifact.runId) continue;
    if (artifact.browserScreenshot) continue;
    const messageId = lastAssistantForRun.get(artifact.runId);
    if (messageId === undefined) continue;
    const bucket = grouped.get(messageId);
    if (bucket) bucket.push(artifact);
    else grouped.set(messageId, [artifact]);
  }
  return grouped;
}
