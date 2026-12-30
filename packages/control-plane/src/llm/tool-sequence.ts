export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmTextContentPart {
  type: "text";
  text: string;
}

export interface LlmImageContentPart {
  type: "image";
  /** Base64 bytes or a full data URL accepted by the provider adapter. */
  image: string;
  mimeType: string;
}

export type LlmContentPart = LlmTextContentPart | LlmImageContentPart;
export type LlmMessageContent = string | LlmContentPart[];

export interface LlmConversationMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: LlmMessageContent;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export const SYNTHETIC_SYNC_TOOL_NAMES = new Set(["browser_takeover_sync"]);

function hasTextContent(content: LlmMessageContent): boolean {
  if (typeof content === "string") return content.length > 0;
  return content.some((part) => part.type === "text" && part.text.length > 0);
}

const INTERRUPTED_TOOL_RESULT_CONTENT = JSON.stringify({
  interrupted: true,
  error:
    "Tool call did not complete because the Run was stopped or interrupted.",
});

/**
 * Normalizes a conversation into a valid LLM tool-call / tool-result sequence:
 * 1. Moves matching tool results immediately after their originating assistant
 *    tool-call turn, recovering from mid-tool Owner steering messages and
 *    interleaved Runs that complete while an Ask approval is suspended, while
 *    never stealing a tool result past a later assistant turn that reuses the
 *    same tool call ID.
 * 2. Synthesizes an interrupted tool result when a Run stopped or crashed
 *    before persisting a tool result, preventing permanent thread poisoning.
 * 3. Drops orphan or duplicate tool messages with no preceding matching call,
 *    while preserving synthetic Control Plane takeover-sync messages.
 */
export function normalizeConversationToolSequence(
  messages: readonly LlmConversationMessage[],
): LlmConversationMessage[] {
  const toolIndicesById = new Map<string, number[]>();
  const assistantIndicesByCallId = new Map<string, number[]>();
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;
    if (message.role === "assistant" && message.toolCalls?.length) {
      const seen = new Set<string>();
      for (const call of message.toolCalls) {
        const id = call.id?.trim() ?? "";
        const name = call.name?.trim() ?? "";
        if (!id || !name || seen.has(id)) continue;
        seen.add(id);
        const list = assistantIndicesByCallId.get(id);
        if (list) list.push(i);
        else assistantIndicesByCallId.set(id, [i]);
      }
    } else if (message.role === "tool") {
      const toolCallId = message.toolCallId?.trim() ?? "";
      if (toolCallId) {
        const indices = toolIndicesById.get(toolCallId);
        if (indices) indices.push(i);
        else toolIndicesById.set(toolCallId, [i]);
      }
    }
  }

  const consumedToolIndices = new Set<number>();
  const normalized: LlmConversationMessage[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;
    if (message.role === "tool") {
      // Preserve synthetic Control Plane takeover-sync messages that have no
      // originating assistant tool-call turn; drop all other orphan/duplicate
      // tool rows.
      const toolName = message.toolName?.trim() ?? "";
      if (
        !consumedToolIndices.has(i) &&
        toolName &&
        SYNTHETIC_SYNC_TOOL_NAMES.has(toolName)
      ) {
        normalized.push({
          ...message,
          toolName,
          toolCallId: message.toolCallId?.trim() ?? "",
        });
      }
      continue;
    }

    if (message.role === "assistant") {
      const rawCalls = message.toolCalls ?? [];
      if (rawCalls.length > 0) {
        const seenCallIds = new Set<string>();
        const validCalls: LlmToolCall[] = [];
        for (const call of rawCalls) {
          const id = call.id?.trim() ?? "";
          const name = call.name?.trim() ?? "";
          if (!id || !name || seenCallIds.has(id)) continue;
          seenCallIds.add(id);
          validCalls.push({ id, name, arguments: call.arguments });
        }

        if (validCalls.length === 0) {
          if (hasTextContent(message.content)) {
            normalized.push({ role: "assistant", content: message.content });
          }
          continue;
        }

        normalized.push({
          role: "assistant",
          content: message.content,
          toolCalls: validCalls,
        });

        for (const call of validCalls) {
          const sameIdAssistants = assistantIndicesByCallId.get(call.id);
          let upperBound = messages.length;
          if (sameIdAssistants) {
            while (
              sameIdAssistants.length > 0 &&
              sameIdAssistants[0]! <= i
            ) {
              sameIdAssistants.shift();
            }
            if (sameIdAssistants.length > 0) {
              upperBound = sameIdAssistants[0]!;
            }
          }

          const candidates = toolIndicesById.get(call.id);
          let matchedIndex: number | undefined;
          if (candidates) {
            while (candidates.length > 0 && candidates[0]! <= i) {
              candidates.shift();
            }
            if (candidates.length > 0 && candidates[0]! < upperBound) {
              matchedIndex = candidates.shift();
            }
          }
          if (matchedIndex !== undefined) {
            consumedToolIndices.add(matchedIndex);
            const toolMessage = messages[matchedIndex]!;
            const resolvedName = toolMessage.toolName?.trim() || call.name;
            normalized.push({
              role: "tool",
              content: toolMessage.content,
              toolCallId: call.id,
              toolName: resolvedName,
            });
          } else {
            normalized.push({
              role: "tool",
              content: INTERRUPTED_TOOL_RESULT_CONTENT,
              toolCallId: call.id,
              toolName: call.name,
            });
          }
        }
        continue;
      }

      if (!hasTextContent(message.content)) continue;
      normalized.push({ role: "assistant", content: message.content });
      continue;
    }

    normalized.push(message);
  }

  return normalized;
}
