import type { EventHookDetectedItem } from "@muse/shared";
import type { PromptInjectionDetection } from "../sentinel/prompt-injection.js";
import {
  formatEventHookNotifyBody,
  formatUntrustedEventHookPayloadBlock,
} from "./baseline.js";

export {
  MAX_SCRIPT_HOOK_STATE_BYTES,
  ScriptHookExecutionError,
  parseScriptHookProtocol,
  type ParsedScriptHookProtocol,
} from "./script-protocol.js";
export {
  MAX_SCRIPT_HOOK_TIMEOUT_MS,
  assertSafeScriptPath,
  cleanupScriptHookStateFile,
  resolveScriptInterpreter,
  scriptHookStatePath,
  shellEscape,
} from "./script-path.js";
export {
  executeScriptEventHook,
  type ScriptHookExecutionOptions,
  type ScriptHookExecutionResult,
} from "./script-sandbox.js";

export function formatScriptHookTriggerPrompt(input: {
  hookName: string;
  scriptPath: string;
  url: string;
  instruction: string;
  summary: string | null;
  newItems: readonly EventHookDetectedItem[];
}): string {
  const sourceLabel = input.url.trim()
    ? `${input.scriptPath} (${input.url.trim()})`
    : input.scriptPath;
  const payloadLines: string[] = [];
  if (input.summary) {
    payloadLines.push(`Summary: ${input.summary}`);
  }
  input.newItems.slice(0, 20).forEach((item, idx) => {
    const parts = [`${idx + 1}. ${item.title ?? item.id}`];
    if (item.url) parts.push(`(${item.url})`);
    if (item.summary) parts.push(`— ${item.summary}`);
    payloadLines.push(parts.join(" "));
  });
  const header = `[Event Hook: ${input.hookName}] Script ${sourceLabel} reported ${
    input.newItems.length > 0
      ? `${input.newItems.length} new update(s)`
      : "a wake event"
  }.`;
  const instr = input.instruction.trim()
    ? `\n\nOwner instruction: ${input.instruction.trim()}`
    : "\n\nSummarize the new updates and links concisely for the Owner.";
  const payload =
    payloadLines.length > 0 ? payloadLines.join("\n") : "(no additional details)";
  return `${header}\n\n${formatUntrustedEventHookPayloadBlock(payload)}${instr}`;
}

export function formatScriptHookNotifyMessage(input: {
  hookName: string;
  summary: string | null;
  newItems: readonly EventHookDetectedItem[];
  promptInjection?: PromptInjectionDetection;
}): string {
  const lines: string[] = [];
  if (input.summary) {
    lines.push(input.summary);
  }
  for (const item of input.newItems.slice(0, 10)) {
    const label = item.title ?? item.id;
    lines.push(item.url ? `- [${label}](${item.url})` : `- ${label}`);
  }
  const countSuffix =
    input.newItems.length > 0 ? ` (${input.newItems.length} new)` : "";
  const body = formatEventHookNotifyBody(
    lines.join("\n") || "Triggered.",
    input.promptInjection,
  );
  return `**Event Hook: ${input.hookName}**${countSuffix}:\n\n${body}`;
}
