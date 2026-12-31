import {
  formatSentinelReason,
  type BackgroundSubagentStatus,
  type SandboxProxyAuth,
} from "@muse/shared";
import { z } from "zod";
import {
  ToolExecutionError,
  type AgentToolContext,
  type AgentToolRegistry,
} from "../agent/tools.js";
import { streamModelTurn } from "../chat/model-stream.js";
import { createAbortError, serializeToolResult } from "../chat/run-model.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  detectPromptInjection,
  wrapUntrustedToolOutput,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import { classifyTaintSource } from "../sentinel/taint.js";
import type { UsageService } from "../usage/service.js";
import {
  assertPublicHttpUrl,
  assertPublicHttpUrlSyntax,
  SsrfBlockedError,
} from "../web/ssrf.js";

export interface BrowserResearchBackgroundRunnerContext {
  workerRunId: string;
  threadId: string;
  signal: AbortSignal;
  proxyAuth?: SandboxProxyAuth;
}

export interface BrowserResearchBackgroundRunnerResult {
  summary: string;
  result?: unknown;
  inputTokens?: number;
  outputTokens?: number;
}

export interface BrowserResearchBackgroundSpawnInput {
  threadId: string;
  parentRunId: string;
  task: string;
  label: string;
  kind: "browse" | "deep_research";
  runner: (
    ctx: BrowserResearchBackgroundRunnerContext,
  ) => Promise<BrowserResearchBackgroundRunnerResult>;
}

export interface BrowserResearchBackgroundSpawnResult {
  id: string;
  status: BackgroundSubagentStatus;
  label: string;
}

export interface BrowserResearchToolsDeps {
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  sandboxClient?: Pick<SandboxClientLike, "readFile" | "readFileRaw">;
  clock?: () => Date;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  /** Test-only escape hatch for loopback fixtures; production always enforces SSRF protection. */
  allowPrivateUrls?: boolean;
  spawnBackground?: (
    input: BrowserResearchBackgroundSpawnInput,
  ) => BrowserResearchBackgroundSpawnResult;
}

export class SentinelBlockedError extends ToolExecutionError {
  constructor(message: string) {
    super(message);
    this.name = "SentinelBlockedError";
  }
}

export class InjectedToolError extends ToolExecutionError {
  constructor(message: string) {
    super(message);
    this.name = "InjectedToolError";
  }
}

export interface GovernedToolInvocationResult {
  output: string;
  rawResult: unknown;
  promptInjectionDetected: boolean;
  detection: PromptInjectionDetection | null;
}

export function isAbortLike(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

export function parseToolParams<T>(schema: z.ZodType<T>, rawParams: unknown): T {
  const parsed = schema.safeParse(rawParams);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "params"}: ${issue.message}`)
      .join("; ");
    throw new ToolExecutionError(`INVALID_ARGUMENTS: ${detail}`);
  }
  return parsed.data;
}

export function parseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Synchronous URL syntax & literal-host SSRF validation. Rejects malformed URLs,
 * non-http(s) schemes, embedded credentials, loopback/private/metadata IPs, and
 * internal host suffixes unless `allowPrivateUrls` is explicitly enabled.
 */
export function assertAllowedUrlSyntax(raw: string, allowPrivateUrls = false): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ToolExecutionError("INVALID_URL: URL must be a valid http or https URL");
  }
  if (allowPrivateUrls) {
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      throw new ToolExecutionError("INVALID_URL: URL must be a valid http or https URL");
    }
    return parsed;
  }
  try {
    return assertPublicHttpUrlSyntax(trimmed);
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw new ToolExecutionError(error.message);
    throw error;
  }
}

/**
 * Full SSRF validation (syntax + DNS private-address resolution check) used for
 * browser navigation URLs unless `allowPrivateUrls` is explicitly enabled.
 */
export async function assertAllowedBrowseUrl(raw: string, allowPrivateUrls = false): Promise<URL> {
  const syntaxChecked = assertAllowedUrlSyntax(raw, allowPrivateUrls);
  if (allowPrivateUrls) return syntaxChecked;
  try {
    return await assertPublicHttpUrl(syntaxChecked.toString());
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw new ToolExecutionError(error.message);
    throw error;
  }
}

export function parseJsonObjectFromOutput(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(candidate);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(trimmed);
  if (direct) return direct;
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  return first >= 0 && last > first ? tryParse(trimmed.slice(first, last + 1)) : null;
}

/**
 * Builds an isolated tool execution context for a background worker Run.
 * Uses only the worker's own `proxyAuth` and NEVER falls back to the parent
 * Run's credentials, which are revoked as soon as the parent Run finishes.
 */
export function buildWorkerToolContext(
  workerCtx: BrowserResearchBackgroundRunnerContext,
  parentContext: AgentToolContext,
): AgentToolContext {
  return {
    runId: workerCtx.workerRunId,
    threadId: workerCtx.threadId,
    toolCallId: parentContext.toolCallId,
    signal: workerCtx.signal,
    ...(workerCtx.proxyAuth ? { proxyAuth: workerCtx.proxyAuth } : {}),
  };
}

function recordPromptInjectionAudit(input: {
  sentinel: SentinelService;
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

export async function runMeteredModelTurn(input: {
  deps: BrowserResearchToolsDeps;
  context: AgentToolContext;
  messages: LlmConversationMessage[];
  tools: ReturnType<AgentToolRegistry["descriptors"]>;
  now: () => Date;
}) {
  const { deps, context, messages, tools, now } = input;
  if (context.signal.aborted) {
    throw createAbortError();
  }
  const budget = deps.usage.evaluateRunBudget(context.runId, now());
  if (budget.exceeded) {
    throw new ToolExecutionError(budget.message ?? "Run budget limit reached");
  }
  const route = deps.models.resolveRoute("reasoning");
  const turn = await streamModelTurn({
    gateway: deps.gateway,
    request: {
      role: route.role,
      provider: route.provider,
      model: route.model,
      threadId: context.threadId,
      runId: context.runId,
      step: deps.usage.countModelSteps(context.runId),
      messages,
      tools,
      signal: context.signal,
    },
    signal: context.signal,
    ...(deps.llmRetryPolicy ? { retryPolicy: deps.llmRetryPolicy } : {}),
  });
  deps.usage.record({
    provider: route.provider,
    model: route.model,
    role: route.role,
    threadId: context.threadId,
    runId: context.runId,
    routineId: null,
    inputTokens: turn.inputTokens,
    outputTokens: turn.outputTokens,
    createdAt: now().getTime(),
  });
  return turn;
}
