import {
  jsonSchema,
  tool,
  type ModelMessage,
  type ToolSet,
} from "ai";
import {
  normalizeConversationToolSequence,
  SYNTHETIC_SYNC_TOOL_NAMES,
  type LlmConversationMessage,
  type LlmMessageContent,
  type LlmTextContentPart,
} from "./tool-sequence.js";

export {
  normalizeConversationToolSequence,
  type LlmContentPart,
  type LlmConversationMessage,
  type LlmImageContentPart,
  type LlmMessageContent,
  type LlmTextContentPart,
  type LlmToolCall,
} from "./tool-sequence.js";

export function llmContentText(content: LlmMessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((part): part is LlmTextContentPart => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

/**
 * Tool schema accepted by the model gateway. Agent tools expose JSON Schema
 * through `inputSchema`, while older local adapters describe it as
 * `parameters`; both are normalized before calling the provider.
 */
export interface LlmToolDescriptor {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  parameters?: Record<string, unknown>;
}

export type LlmToolDefinition = LlmToolDescriptor;

export function normalizeArguments(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function toModelMessages(
  messages: LlmConversationMessage[],
): ModelMessage[] {
  const normalized = normalizeConversationToolSequence(messages);
  const activeCallIds = new Set<string>();
  return normalized.map((message) => {
    if (message.role === "tool") {
      const toolCallId = message.toolCallId ?? "unknown";
      const toolName = message.toolName ?? "unknown";
      // OpenAI, DeepSeek, Anthropic, and Gemini reject orphan role="tool"
      // messages that have no preceding assistant tool_call. Convert synthetic
      // Control Plane sync events (e.g. browser_takeover_sync) to user context
      // at the provider wire boundary while preserving their safety fencing.
      if (
        !activeCallIds.has(toolCallId) &&
        SYNTHETIC_SYNC_TOOL_NAMES.has(toolName)
      ) {
        return {
          role: "user",
          content: `[${toolName}]\n${llmContentText(message.content)}`,
        } satisfies ModelMessage;
      }
      activeCallIds.delete(toolCallId);
      return {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId,
            toolName,
            output: { type: "text", value: llmContentText(message.content) },
          },
        ],
      } satisfies ModelMessage;
    }
    if (message.role === "assistant") {
      activeCallIds.clear();
      const text = llmContentText(message.content);
      if (message.toolCalls && message.toolCalls.length > 0) {
        for (const call of message.toolCalls) activeCallIds.add(call.id);
        return {
          role: "assistant",
          content: [
            ...(text ? [{ type: "text" as const, text }] : []),
            ...message.toolCalls.map((call) => ({
              type: "tool-call" as const,
              toolCallId: call.id,
              toolName: call.name,
              input: call.arguments,
            })),
          ],
        } satisfies ModelMessage;
      }
      return {
        role: "assistant",
        content: text,
      } satisfies ModelMessage;
    }
    activeCallIds.clear();
    if (message.role === "system") {
      return {
        role: "system",
        content: llmContentText(message.content),
      } satisfies ModelMessage;
    }
    if (typeof message.content === "string") {
      return {
        role: "user",
        content: message.content,
      } satisfies ModelMessage;
    }
    return {
      role: "user",
      content: message.content.map((part) => {
        if (part.type === "text") {
          return { type: "text" as const, text: part.text };
        }
        const dataUrl = part.image.startsWith("data:")
          ? part.image
          : `data:${part.mimeType};base64,${part.image}`;
        return {
          type: "image" as const,
          image: dataUrl,
          mediaType: part.mimeType,
        };
      }),
    } satisfies ModelMessage;
  });
}

export function toToolSet(descriptors: LlmToolDescriptor[] | undefined): ToolSet {
  const tools: ToolSet = {};
  for (const descriptor of descriptors ?? []) {
    const schema =
      descriptor.inputSchema ??
      descriptor.parameters ?? {
        type: "object",
        properties: {},
      };
    tools[descriptor.name] = tool({
      description: descriptor.description,
      inputSchema: jsonSchema(schema as Parameters<typeof jsonSchema>[0]),
    });
  }
  return tools;
}

export function extractRawReasoningText(rawValue: unknown): string | null {
  if (!rawValue || typeof rawValue !== "object") return null;
  const record = rawValue as Record<string, unknown>;
  const stringFrom = (value: unknown): string | null => {
    if (typeof value === "string" && value.length > 0) return value;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = value as Record<string, unknown>;
      for (const key of ["text", "content", "thinking"]) {
        if (typeof nested[key] === "string" && (nested[key] as string).length > 0) {
          return nested[key] as string;
        }
      }
    }
    return null;
  };
  for (const key of ["reasoning_content", "reasoning"]) {
    const value = stringFrom(record[key]);
    if (value) return value;
  }
  const choices = Array.isArray(record.choices) ? record.choices : null;
  if (choices) {
    for (const choice of choices) {
      if (!choice || typeof choice !== "object") continue;
      const choiceRecord = choice as Record<string, unknown>;
      for (const containerKey of ["delta", "message"]) {
        const container = choiceRecord[containerKey];
        if (!container || typeof container !== "object") continue;
        const containerRecord = container as Record<string, unknown>;
        for (const key of ["reasoning_content", "reasoning", "thinking"]) {
          const value = stringFrom(containerRecord[key]);
          if (value) return value;
        }
      }
    }
  }
  // Anthropic-style raw content_block_delta chunks are also accepted as a
  // fallback for compatible endpoints that emit thinking_delta events.
  const delta = record.delta;
  if (delta && typeof delta === "object" && !Array.isArray(delta)) {
    const deltaRecord = delta as Record<string, unknown>;
    if (
      deltaRecord.type === "thinking_delta" ||
      deltaRecord.type === "reasoning_delta"
    ) {
      const value = stringFrom(deltaRecord.thinking ?? deltaRecord.reasoning);
      if (value) return value;
    }
  }
  return null;
}
