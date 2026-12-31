import { formatSentinelReason } from "@muse/shared";
import { ToolExecutionError, type AgentToolContext } from "../agent/tools.js";
import { createAbortError, serializeToolResult } from "../chat/run-model.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  detectPromptInjection,
  wrapUntrustedToolOutput,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import { classifyTaintSource } from "../sentinel/taint.js";
import {
  InjectedToolError,
  SentinelBlockedError,
  assertAllowedBrowseUrl,
  assertAllowedUrlSyntax,
  isAbortLike,
} from "./browser-tool-guards.js";
import type {
  BrowserResearchToolsDeps,
  GovernedToolInvocationResult,
} from "./browser-research-types.js";

function recordPromptInjectionAudit(input: {
  sentinel: BrowserResearchToolsDeps["sentinel"];
  action: SentinelAction;
  context: Pick<AgentToolContext, "runId" | "threadId">;
  toolCallId: string;
  toolName: string;
  detection: PromptInjectionDetection;
  nowMs: number;
}): void {
  input.sentinel.markRunTainted(
    input.context.runId,
    "prompt_injection_detected",
  );
  const categories = input.detection.categories.join(",");
  const reasonParams = { source: input.toolName, categories };
  input.sentinel.audit.append(
    input.action,
    {
      effect: "ask",
      source: "security",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("prompt_injection_detected", reasonParams),
      reasonCode: "prompt_injection_detected",
      reasonParams,
    },
    {
      threadId: input.context.threadId,
      runId: input.context.runId,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      approvalId: null,
      createdAt: input.nowMs,
    },
  );
}

export async function invokeSentinelGovernedTool(input: {
  deps: BrowserResearchToolsDeps;
  allowedTools: ReadonlySet<string>;
  toolName: string;
  rawParams: Record<string, unknown>;
  context: AgentToolContext;
  toolCallId: string;
  now: () => Date;
  skipUrlCheck?: boolean;
}): Promise<GovernedToolInvocationResult> {
  const { deps, allowedTools, toolName, rawParams, context, toolCallId, now } =
    input;
  if (context.signal.aborted) {
    throw createAbortError();
  }
  if (!allowedTools.has(toolName)) {
    throw new ToolExecutionError(
      `TOOL_NOT_ALLOWED: Tool "${toolName}" is not permitted in this operation`,
    );
  }
  const tool = deps.tools.get(toolName);
  if (!tool) {
    throw new ToolExecutionError(
      `TOOL_UNAVAILABLE: Required tool "${toolName}" is not registered`,
    );
  }

  const validation = deps.tools.validate(toolName, rawParams);
  if (!validation.ok) {
    const detail = validation.issues
      .map((issue) => `${issue.path || "params"}: ${issue.message}`)
      .join("; ");
    throw new ToolExecutionError(`INVALID_ARGUMENTS: ${detail}`);
  }
  const params = validation.data;
  if (!input.skipUrlCheck) {
    if (toolName === "browser_navigate") {
      await assertAllowedBrowseUrl(
        typeof params.url === "string" ? params.url : "",
        deps.allowPrivateUrls,
      );
    } else if (toolName === "web_fetch") {
      assertAllowedUrlSyntax(
        typeof params.url === "string" ? params.url : "",
        deps.allowPrivateUrls,
      );
    }
  }

  const action = tool.buildAction(params);
  const taintRecord = deps.sentinel.taint.record(context.runId);
  const runTaintSources = taintRecord?.sources ?? [];
  const runTainted = deps.sentinel.isRunTainted(context.runId);
  const decision = deps.sentinel.evaluate(action, {
    runId: context.runId,
    runTainted,
    runTaintSources,
  });

  deps.sentinel.audit.append(action, decision, {
    threadId: context.threadId,
    runId: context.runId,
    toolCallId,
    toolName,
    approvalId: null,
    createdAt: now().getTime(),
  });

  // Fail-closed: never bypass Sentinel when an action is denied or requires Owner approval.
  if (decision.effect !== "allow") {
    throw new SentinelBlockedError(
      `Sentinel blocked/requires approval for ${toolName}: ${decision.reason}`,
    );
  }

  let rawResult: unknown;
  try {
    rawResult = await tool.execute(params, {
      runId: context.runId,
      threadId: context.threadId,
      toolCallId,
      signal: context.signal,
      ...(context.proxyAuth ? { proxyAuth: context.proxyAuth } : {}),
    });
  } catch (error) {
    if (isAbortLike(error, context.signal)) {
      throw createAbortError();
    }
    const rawMessage = error instanceof Error ? error.message : String(error);
    const detection = detectPromptInjection(rawMessage);
    if (detection.detected) {
      recordPromptInjectionAudit({
        sentinel: deps.sentinel,
        action,
        context,
        toolCallId,
        toolName,
        detection,
        nowMs: now().getTime(),
      });
      throw new InjectedToolError(
        wrapUntrustedToolOutput({
          toolName,
          content: rawMessage,
          detection,
        }),
      );
    }
    throw error;
  }

  const taintSource = classifyTaintSource(action);
  if (taintSource) {
    deps.sentinel.markRunTainted(context.runId, taintSource);
  }

  const serialized = serializeToolResult(rawResult);
  const detection = detectPromptInjection(serialized);
  if (detection.detected) {
    recordPromptInjectionAudit({
      sentinel: deps.sentinel,
      action,
      context,
      toolCallId,
      toolName,
      detection,
      nowMs: now().getTime(),
    });
    return {
      output: wrapUntrustedToolOutput({
        toolName,
        content: serialized,
        detection,
      }),
      rawResult,
      promptInjectionDetected: true,
      detection,
    };
  }

  return {
    output: serialized,
    rawResult,
    promptInjectionDetected: false,
    detection: null,
  };
}
