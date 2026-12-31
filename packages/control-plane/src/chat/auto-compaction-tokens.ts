import type {
  LlmConversationMessage,
  LlmToolDescriptor,
} from "../llm/gateway.js";
import { CHARS_PER_TOKEN } from "./thread-clear-boundary.js";

const IMAGE_PART_TOKENS = 1024;

export function estimateMessageTokens(message: LlmConversationMessage): number {
  let chars = 0;
  let imageTokens = 0;

  if (typeof message.content === "string") {
    chars += message.content.length;
  } else {
    for (const part of message.content) {
      if (part.type === "text") {
        chars += part.text.length;
      } else if (part.type === "image") {
        imageTokens += IMAGE_PART_TOKENS;
      }
    }
  }

  if (message.toolCalls && message.toolCalls.length > 0) {
    for (const call of message.toolCalls) {
      chars +=
        call.id.length +
        call.name.length +
        JSON.stringify(call.arguments ?? {}).length;
    }
  }
  if (message.toolName) {
    chars += message.toolName.length;
  }
  if (message.toolCallId) {
    chars += message.toolCallId.length;
  }

  return Math.ceil(chars / CHARS_PER_TOKEN) + imageTokens;
}

export function estimateConversationTokens(
  messages: readonly LlmConversationMessage[],
  tools?: readonly LlmToolDescriptor[],
): number {
  let total = 0;
  for (const message of messages) {
    total += estimateMessageTokens(message);
  }
  if (tools && tools.length > 0) {
    total += Math.ceil(JSON.stringify(tools).length / CHARS_PER_TOKEN);
  }
  return total;
}
