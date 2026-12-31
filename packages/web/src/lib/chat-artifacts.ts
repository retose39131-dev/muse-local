import type { ArtifactDto, ChatMessageDto, ChatWidgetDto } from "@muse/shared";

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

export interface PartitionedWidgets {
  byMessage: Map<number, ChatWidgetDto[]>;
  orphanWidgets: ChatWidgetDto[];
}

/**
 * Partitions inline Chat Widgets into those attached to a displayed assistant
 * message (preferring explicit `messageId`, falling back to the last displayed
 * assistant message of `runId`) and orphan widgets from tool-only Runs.
 */
export function partitionWidgetsForMessages(
  messages: readonly ChatMessageDto[],
  widgets: readonly ChatWidgetDto[],
): PartitionedWidgets {
  const assistantMessageIds = new Set<number>();
  const lastAssistantForRun = new Map<string, number>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    if (message.status === "failed" && message.content.length === 0) continue;
    assistantMessageIds.add(message.id);
    if (message.runId) {
      lastAssistantForRun.set(message.runId, message.id);
    }
  }
  const byMessage = new Map<number, ChatWidgetDto[]>();
  const orphanWidgets: ChatWidgetDto[] = [];
  for (const widget of widgets) {
    let messageId: number | undefined;
    if (
      typeof widget.messageId === "number" &&
      assistantMessageIds.has(widget.messageId)
    ) {
      messageId = widget.messageId;
    } else if (widget.runId) {
      messageId = lastAssistantForRun.get(widget.runId);
    }
    if (messageId === undefined) {
      orphanWidgets.push(widget);
      continue;
    }
    const bucket = byMessage.get(messageId);
    if (bucket) bucket.push(widget);
    else byMessage.set(messageId, [widget]);
  }
  return { byMessage, orphanWidgets };
}

/**
 * Maps inline Chat Widgets to their explicit assistant message when present,
 * falling back to the last assistant message produced by the widget's Run.
 */
export function widgetsByMessage(
  messages: readonly ChatMessageDto[],
  widgets: readonly ChatWidgetDto[],
): Map<number, ChatWidgetDto[]> {
  return partitionWidgetsForMessages(messages, widgets).byMessage;
}
