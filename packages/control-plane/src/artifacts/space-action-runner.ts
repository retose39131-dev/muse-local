import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { formatSentinelReason, type ArtifactDto } from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import {
  detectPromptInjection,
  isUntrustedOutputTool,
} from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import { classifyTaintSource, type RunTaintSource } from "../sentinel/taint.js";
import type { UsageService } from "../usage/service.js";
import { SPACE_ACTION_BOOTSTRAP_SCRIPT } from "./space-action-bootstrap.js";
import type { SpaceDbManager } from "./space-db.js";
import type { SpaceStateStore } from "./space-state-store.js";

export const DEFAULT_SPACE_ACTION_TIMEOUT_MS = 5_000;
export const DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES = 512 * 1024;
export const DEFAULT_SPACE_ACTION_MAX_RPC_CALLS = 64;
export const MAX_SPACE_ACTION_EMITTED_EVENTS = 16;
export const MAX_SPACE_ACTION_EVENT_BYTES = 16 * 1024;
export const MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES = 64 * 1024;
export const MAX_SPACE_ACTION_INFERENCE_CALLS = 2;
export const MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS = 1_024;
export const MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS = 4_000;
export const MAX_CONCURRENT_ACTIONS_PER_SPACE = 2;
export const MAX_CONCURRENT_ACTIONS_GLOBAL = 8;

const MAX_STDERR_BYTES = 16 * 1024;
const MAX_INFERENCE_PROMPT_CHARS = 32_768;

/**
 * Explicit allowlist of safe read-only / domain tools a Space action may call
 * via `ctx.tool(name, params)`. Every other tool (including Sandbox, edit,
 * thread write, routine creation, hooks, browser, system files, memory, DB,
 * sidebar, widgets, and Space recursion tools) is denied fail-closed.
 */
export const ALLOWED_SPACE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_artifacts",
  "read_artifact",
  "list_goals",
  "list_feed_posts",
  "list_ideas",
  "routine_list",
  "routine_status",
  "todo_read",
  "web_search",
  "web_fetch",
]);

export interface SpaceArtifactContext {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
}

export interface SpaceEmittedEvent {
  event: string;
  payload: unknown;
}

export interface SpaceActionInferenceOptions {
  system?: string;
  maxTokens?: number;
}

export interface RunSpaceActionOptions {
  artifact: Pick<ArtifactDto, "id" | "title" | "fileName" | "mimeType">;
  code: string;
  input: Record<string, unknown>;
  spaceDb: SpaceDbManager;
  spaceStates: SpaceStateStore;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  extraAllowedTools?: readonly string[];
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  threadId?: string | null;
  runId?: string | null;
  timeoutMs?: number;
  maxOutputBytes?: number;
  maxRpcCalls?: number;
  signal?: AbortSignal;
}

export interface RunSpaceActionResult {
  result: unknown;
  stateMutated: boolean;
  state?: Record<string, unknown>;
  stateUpdatedAt?: string | null;
  emittedEvents: SpaceEmittedEvent[];
}

export class SpaceActionExecutionError extends Error {
  readonly code: string;
  stateMutated?: boolean;
  state?: Record<string, unknown>;
  stateUpdatedAt?: string | null;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SpaceActionExecutionError";
    this.code = code;
  }
}

interface ConcurrencyWaiter {
  spaceId: string;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

class SpaceActionConcurrencyGate {
  private globalActive = 0;
  private readonly perSpaceActive = new Map<string, number>();
  private readonly waiters: ConcurrencyWaiter[] = [];

  private canAcquire(spaceId: string): boolean {
    if (this.globalActive >= MAX_CONCURRENT_ACTIONS_GLOBAL) return false;
    return (this.perSpaceActive.get(spaceId) ?? 0) < MAX_CONCURRENT_ACTIONS_PER_SPACE;
  }

  private grant(spaceId: string): () => void {
    this.globalActive += 1;
    this.perSpaceActive.set(spaceId, (this.perSpaceActive.get(spaceId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.globalActive = Math.max(0, this.globalActive - 1);
      const nextCount = (this.perSpaceActive.get(spaceId) ?? 1) - 1;
      if (nextCount <= 0) {
        this.perSpaceActive.delete(spaceId);
      } else {
        this.perSpaceActive.set(spaceId, nextCount);
      }
      this.drainWaiters();
    };
  }

  private drainWaiters(): void {
    for (let i = 0; i < this.waiters.length; ) {
      const waiter = this.waiters[i]!;
      if (!this.canAcquire(waiter.spaceId)) {
        i += 1;
        continue;
      }
      this.waiters.splice(i, 1);
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener("abort", waiter.onAbort);
      }
      waiter.resolve(this.grant(waiter.spaceId));
    }
  }

  acquire(spaceId: string, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      return Promise.reject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_ABORTED",
          "SPACE_ACTION_ABORTED: Space action was aborted",
        ),
      );
    }
    if (this.canAcquire(spaceId)) {
      return Promise.resolve(this.grant(spaceId));
    }
    return new Promise<() => void>((resolve, reject) => {
      const waiter: ConcurrencyWaiter = { spaceId, resolve, reject, signal };
      if (signal) {
        const onAbort = () => {
          const idx = this.waiters.indexOf(waiter);
          if (idx !== -1) this.waiters.splice(idx, 1);
          reject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_ABORTED",
              "SPACE_ACTION_ABORTED: Space action was aborted",
            ),
          );
        };
        waiter.onAbort = onAbort;
        signal.addEventListener("abort", onAbort, { once: true });
      }
      this.waiters.push(waiter);
    });
  }
}

const concurrencyGate = new SpaceActionConcurrencyGate();

function getIsolatedActionCwd(): string {
  const dir = path.join(os.tmpdir(), `muse-space-action-cwd-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatErrorWithCode(error: unknown): { code: string; message: string } {
  if (error instanceof SpaceActionExecutionError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof AppError) {
    return { code: error.code, message: `${error.code}: ${error.message}` };
  }
  if (error instanceof Error) {
    const rawCode =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "SPACE_ACTION_ERROR";
    const msg = error.message || error.name || "Space action failed";
    return {
      code: rawCode,
      message: msg.includes(rawCode) ? msg : `${rawCode}: ${msg}`,
    };
  }
  return { code: "SPACE_ACTION_ERROR", message: String(error) };
}

function isAllowedSpaceTool(
  toolName: string,
  extraAllowedTools?: readonly string[],
): boolean {
  const normalized = toolName.trim().toLowerCase();
  if (!normalized) return false;
  if (ALLOWED_SPACE_TOOL_NAMES.has(normalized)) return true;
  if (
    extraAllowedTools?.some((name) => name.trim().toLowerCase() === normalized)
  ) {
    return true;
  }
  return false;
}

async function runSpaceInference(input: {
  prompt: string;
  opts?: SpaceActionInferenceOptions;
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  threadId: string | null;
  runId: string | null;
  signal: AbortSignal;
}): Promise<string> {
  if (!input.llmGateway) {
    throw new SpaceActionExecutionError(
      "SPACE_INFERENCE_UNAVAILABLE",
      "SPACE_INFERENCE_UNAVAILABLE: LLM gateway is not configured for Space actions",
    );
  }
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > MAX_INFERENCE_PROMPT_CHARS) {
    throw new SpaceActionExecutionError(
      "INVALID_INFERENCE_PROMPT",
      `INVALID_INFERENCE_PROMPT: prompt must be between 1 and ${MAX_INFERENCE_PROMPT_CHARS} characters`,
    );
  }

  if (input.usage) {
    if (input.runId) {
      const verdict = input.usage.evaluateRunBudget(input.runId);
      if (verdict.exceeded) {
        throw new SpaceActionExecutionError(
          "SPACE_INFERENCE_BUDGET_EXCEEDED",
          `SPACE_INFERENCE_BUDGET_EXCEEDED: ${verdict.message ?? verdict.kind ?? "budget limit exceeded"}`,
        );
      }
    } else if (input.usage.isOverGlobalBudget()) {
      throw new SpaceActionExecutionError(
        "SPACE_INFERENCE_BUDGET_EXCEEDED",
        "SPACE_INFERENCE_BUDGET_EXCEEDED: Global inference budget exceeded",
      );
    }
  }

  const maxTokens = Math.max(
    1,
    Math.min(
      MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS,
      Math.floor(input.opts?.maxTokens ?? MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS),
    ),
  );
  const maxChars = maxTokens * 4;

  let provider = "space-stub";
  let model = "space-stub";
  if (input.models) {
    const route = input.models.resolveRoute("reasoning");
    provider = route.provider;
    model = route.model;
  }

  const messages: LlmConversationMessage[] = [];
  let systemChars = 0;
  if (typeof input.opts?.system === "string" && input.opts.system.trim()) {
    const cappedSystem = input.opts.system
      .trim()
      .slice(0, MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS);
    systemChars = cappedSystem.length;
    messages.push({ role: "system", content: cappedSystem });
  }
  messages.push({ role: "user", content: prompt });

  const streamAbort = new AbortController();
  const onParentAbort = () => streamAbort.abort();
  if (input.signal.aborted) {
    streamAbort.abort();
  } else {
    input.signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let output = "";
  let recordedInputTokens = Math.max(1, Math.ceil((prompt.length + systemChars) / 4));
  let recordedOutputTokens = 0;
  let sawUsage = false;

  try {
    for await (const event of input.llmGateway.stream({
      role: "reasoning",
      provider,
      model,
      threadId: input.threadId ?? "main",
      runId: input.runId ?? `space_inf_${randomUUID()}`,
      step: 0,
      messages,
      signal: streamAbort.signal,
    })) {
      if (event.type === "text-delta") {
        output += event.text;
        if (output.length >= maxChars) {
          output = output.slice(0, maxChars);
          streamAbort.abort();
          break;
        }
      } else if (event.type === "done" && event.usage) {
        recordedInputTokens = event.usage.inputTokens;
        recordedOutputTokens = event.usage.outputTokens;
        sawUsage = true;
      }
    }
  } finally {
    input.signal.removeEventListener("abort", onParentAbort);
    if (input.usage) {
      input.usage.record({
        provider,
        model,
        role: "reasoning",
        threadId: input.threadId,
        runId: input.runId,
        inputTokens: recordedInputTokens,
        outputTokens: sawUsage
          ? recordedOutputTokens
          : Math.max(0, Math.ceil(output.length / 4)),
      });
    }
  }
  return output;
}

interface SpaceRpcInvocationState {
  stateMutated: boolean;
  latestState?: Record<string, unknown>;
  latestStateUpdatedAt?: string | null;
  emittedEvents: SpaceEmittedEvent[];
  emittedEventsBytes: number;
  inferenceCount: number;
  taintSources: Set<RunTaintSource>;
}

async function dispatchSpaceRpc(input: {
  id: number;
  method: string;
  args: Record<string, unknown>;
  options: RunSpaceActionOptions;
  state: SpaceRpcInvocationState;
  signal: AbortSignal;
}): Promise<unknown> {
  const { id, method, args, options, state, signal } = input;
  const artifactId = options.artifact.id;

  switch (method) {
    case "db.query":
      return await options.spaceDb.queryAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.get":
      return await options.spaceDb.getAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.run":
      return await options.spaceDb.runAsync(
        artifactId,
        String(args.sql ?? ""),
        args.params,
      );
    case "db.exec":
      await options.spaceDb.execAsync(artifactId, String(args.sql ?? ""));
      return { ok: true };
    case "state.get":
      return (await options.spaceStates.read(artifactId)).state;
    case "state.set": {
      if (!isRecord(args.state)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: ctx.state.set requires a plain JSON object",
        );
      }
      const written = await options.spaceStates.write(artifactId, args.state);
      state.stateMutated = true;
      state.latestState = written.state;
      state.latestStateUpdatedAt = written.updatedAt;
      return written.state;
    }
    case "state.patch": {
      if (!isRecord(args.patch)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: ctx.state.patch requires a plain JSON object",
        );
      }
      const written = await options.spaceStates.patch(artifactId, args.patch);
      state.stateMutated = true;
      state.latestState = written.state;
      state.latestStateUpdatedAt = written.updatedAt;
      return written.state;
    }
    case "emit": {
      const eventName = typeof args.event === "string" ? args.event.trim() : "";
      if (!eventName || eventName.length > 120) {
        throw new SpaceActionExecutionError(
          "INVALID_EMIT_EVENT",
          "INVALID_EMIT_EVENT: event name must be a non-empty string (<= 120 chars)",
        );
      }
      if (state.emittedEvents.length >= MAX_SPACE_ACTION_EMITTED_EVENTS) {
        throw new SpaceActionExecutionError(
          "SPACE_EMIT_LIMIT_EXCEEDED",
          `SPACE_EMIT_LIMIT_EXCEEDED: Space action exceeded maximum of ${MAX_SPACE_ACTION_EMITTED_EVENTS} emitted events`,
        );
      }
      const entry: SpaceEmittedEvent = {
        event: eventName,
        payload: args.payload ?? null,
      };
      const eventBytes = Buffer.byteLength(JSON.stringify(entry), "utf8");
      if (
        eventBytes > MAX_SPACE_ACTION_EVENT_BYTES ||
        state.emittedEventsBytes + eventBytes > MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES
      ) {
        throw new SpaceActionExecutionError(
          "SPACE_EMIT_PAYLOAD_TOO_LARGE",
          `SPACE_EMIT_PAYLOAD_TOO_LARGE: Emitted event payload exceeds size limits (${MAX_SPACE_ACTION_EVENT_BYTES}B/event, ${MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES}B/invocation)`,
        );
      }
      state.emittedEventsBytes += eventBytes;
      state.emittedEvents.push(entry);
      return { ok: true };
    }
    case "tool": {
      const toolName = typeof args.name === "string" ? args.name.trim() : "";
      const rawParams = args.params === undefined ? {} : args.params;
      if (!toolName) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          "SPACE_TOOL_DENIED: Tool name is required",
        );
      }
      if (!isAllowedSpaceTool(toolName, options.extraAllowedTools)) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" is not permitted inside Space actions`,
        );
      }
      if (!options.sentinel || !options.tools) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          "SPACE_TOOL_DENIED: Tool execution is unavailable without Sentinel authorization",
        );
      }
      const tool = options.tools.get(toolName);
      if (!tool) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Unknown tool "${toolName}"`,
        );
      }
      const validation = options.tools.validate(toolName, rawParams);
      if (!validation.ok) {
        const reason =
          validation.issues[0]?.message ?? "Invalid tool parameters";
        throw new SpaceActionExecutionError(
          "INVALID_TOOL_PARAMS",
          `INVALID_TOOL_PARAMS: ${reason}`,
        );
      }
      const action = tool.buildAction(validation.data);
      const decision = options.sentinel.evaluate(action, {
        runId: options.runId ?? null,
        runTainted: state.taintSources.size > 0,
        runTaintSources: [...state.taintSources],
      });
      options.sentinel.audit.append(action, decision, {
        threadId: options.threadId ?? null,
        runId: options.runId ?? null,
        toolCallId: `space_rpc_${id}`,
        toolName,
      });
      if (decision.effect !== "allow") {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" denied by Sentinel (${decision.effect}: ${decision.reason})`,
        );
      }
      const toolResult = await tool.execute(validation.data, {
        runId: options.runId ?? `space_action_${randomUUID()}`,
        threadId: options.threadId ?? "main",
        toolCallId: `space_rpc_${id}`,
        signal,
      });

      const taintSource = classifyTaintSource(action);
      if (taintSource) {
        state.taintSources.add(taintSource);
        if (options.runId) {
          options.sentinel.markRunTainted(options.runId, taintSource);
        }
      }

      if (isUntrustedOutputTool(toolName)) {
        let serializedOutput = "";
        try {
          serializedOutput =
            typeof toolResult === "string"
              ? toolResult
              : JSON.stringify(toolResult ?? null);
        } catch {
          serializedOutput = String(toolResult);
        }
        const detection = detectPromptInjection(serializedOutput);
        if (detection.detected) {
          state.taintSources.add("prompt_injection_detected");
          if (options.runId) {
            options.sentinel.markRunTainted(
              options.runId,
              "prompt_injection_detected",
            );
          }
          const categories = detection.categories.join(",");
          const reasonParams = { source: toolName, categories };
          options.sentinel.audit.append(
            action,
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
              threadId: options.threadId ?? null,
              runId: options.runId ?? null,
              toolCallId: `space_rpc_${id}`,
              toolName,
              approvalId: null,
            },
          );
        }
      }

      return toolResult;
    }
    case "inference": {
      state.inferenceCount += 1;
      if (state.inferenceCount > MAX_SPACE_ACTION_INFERENCE_CALLS) {
        throw new SpaceActionExecutionError(
          "SPACE_INFERENCE_LIMIT_EXCEEDED",
          `SPACE_INFERENCE_LIMIT_EXCEEDED: Space action exceeded maximum of ${MAX_SPACE_ACTION_INFERENCE_CALLS} inference calls`,
        );
      }
      const prompt = typeof args.prompt === "string" ? args.prompt : "";
      const rawOpts = isRecord(args.opts) ? args.opts : undefined;
      const infOpts: SpaceActionInferenceOptions | undefined = rawOpts
        ? {
            ...(typeof rawOpts.system === "string"
              ? { system: rawOpts.system }
              : {}),
            ...(typeof rawOpts.maxTokens === "number" &&
            Number.isFinite(rawOpts.maxTokens)
              ? { maxTokens: rawOpts.maxTokens }
              : {}),
          }
        : undefined;
      return await runSpaceInference({
        prompt,
        opts: infOpts,
        llmGateway: options.llmGateway,
        models: options.models,
        usage: options.usage,
        threadId: options.threadId ?? null,
        runId: options.runId ?? null,
        signal,
      });
    }
    default:
      throw new SpaceActionExecutionError(
        "UNKNOWN_RPC_METHOD",
        `UNKNOWN_RPC_METHOD: Unsupported RPC method "${method}"`,
      );
  }
}

export async function runSpaceAction(
  options: RunSpaceActionOptions,
): Promise<RunSpaceActionResult> {
  if (options.signal?.aborted) {
    throw new SpaceActionExecutionError(
      "SPACE_ACTION_ABORTED",
      "SPACE_ACTION_ABORTED: Space action was aborted",
    );
  }

  const releaseSlot = await concurrencyGate.acquire(
    options.artifact.id,
    options.signal,
  );

  try {
    if (options.signal?.aborted) {
      throw new SpaceActionExecutionError(
        "SPACE_ACTION_ABORTED",
        "SPACE_ACTION_ABORTED: Space action was aborted",
      );
    }

    const timeoutMs = Math.max(
      50,
      Math.floor(options.timeoutMs ?? DEFAULT_SPACE_ACTION_TIMEOUT_MS),
    );
    const maxOutputBytes = Math.max(
      1_024,
      Math.floor(options.maxOutputBytes ?? DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES),
    );
    const maxRpcCalls = Math.max(
      1,
      Math.floor(options.maxRpcCalls ?? DEFAULT_SPACE_ACTION_MAX_RPC_CALLS),
    );
    const maxTotalStdoutBytes = Math.max(maxOutputBytes * 4, 2 * 1024 * 1024);

    const channelToken = randomBytes(16).toString("hex");
    const invocationAbort = new AbortController();

    const child = spawn(
      process.execPath,
      [
        "--permission",
        "--no-addons",
        "--disable-proto=throw",
        "--max-old-space-size=64",
        "-e",
        SPACE_ACTION_BOOTSTRAP_SCRIPT,
      ],
      {
        env: {},
        cwd: getIsolatedActionCwd(),
        stdio: ["pipe", "pipe", "pipe"],
      },
    );

    const seededTaint = new Set<RunTaintSource>(
      options.sentinel && options.runId
        ? options.sentinel.taint.sources(options.runId)
        : [],
    );
    const invocation: SpaceRpcInvocationState = {
      stateMutated: false,
      emittedEvents: [],
      emittedEventsBytes: 0,
      inferenceCount: 0,
      taintSources: seededTaint,
    };
    let rpcCount = 0;

    let settled = false;
    let stderrBytes = 0;
    let stderrText = "";
    let totalStdoutBytes = 0;
    let stdoutLineBuffer = "";
    let stdoutLineBytes = 0;
    const stdoutDecoder = new StringDecoder("utf8");
    let rpcChain: Promise<void> = Promise.resolve();

    const killChild = () => {
      if (!child.killed && child.exitCode === null) {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore already exited child.
        }
      }
    };

    const writeToChild = (payload: Record<string, unknown>): void => {
      if (child.stdin.destroyed || !child.stdin.writable) return;
      try {
        child.stdin.write(`${JSON.stringify(payload)}\n`);
      } catch {
        // Child closed stdin before receiving reply.
      }
    };

    return await new Promise<RunSpaceActionResult>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let onExternalAbort: (() => void) | undefined;

      const cleanup = () => {
        if (timer !== undefined) clearTimeout(timer);
        if (onExternalAbort) {
          options.signal?.removeEventListener("abort", onExternalAbort);
        }
      };

      const finishResolve = (value: RunSpaceActionResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        killChild();
        resolve(value);
      };

      const finishReject = (error: Error) => {
        if (settled) return;
        settled = true;
        invocationAbort.abort();
        cleanup();
        killChild();
        if (invocation.stateMutated && error instanceof SpaceActionExecutionError) {
          error.stateMutated = true;
          error.state = invocation.latestState;
          error.stateUpdatedAt = invocation.latestStateUpdatedAt;
        }
        reject(error);
      };

      timer = setTimeout(() => {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_TIMEOUT",
            `SPACE_ACTION_TIMEOUT: Space action timed out after ${timeoutMs}ms`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();

      onExternalAbort = () => {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_ABORTED",
            "SPACE_ACTION_ABORTED: Space action was aborted",
          ),
        );
      };
      if (options.signal) {
        if (options.signal.aborted) {
          onExternalAbort();
          return;
        }
        options.signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      child.stdin.on("error", () => {
        // Ignore EPIPE when child exits or is killed.
      });

      child.on("error", (error) => {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_SPAWN_FAILED",
            `SPACE_ACTION_SPAWN_FAILED: ${error.message}`,
          ),
        );
      });

      child.stderr.on("data", (chunk: Buffer) => {
        if (stderrBytes >= MAX_STDERR_BYTES) return;
        const remaining = MAX_STDERR_BYTES - stderrBytes;
        const slice =
          chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
        stderrBytes += slice.length;
        stderrText += slice.toString("utf8");
      });

      const handleRpc = async (
        id: number,
        method: string,
        args: Record<string, unknown>,
      ): Promise<void> => {
        if (settled) return;
        rpcCount += 1;
        if (rpcCount > maxRpcCalls) {
          finishReject(
            new SpaceActionExecutionError(
              "SPACE_RPC_LIMIT_EXCEEDED",
              `SPACE_RPC_LIMIT_EXCEEDED: Space action exceeded maximum of ${maxRpcCalls} RPC calls`,
            ),
          );
          return;
        }

        try {
          const rpcResult = await dispatchSpaceRpc({
            id,
            method,
            args,
            options,
            state: invocation,
            signal: invocationAbort.signal,
          });
          const replyPayload = {
            type: "rpc_result",
            id,
            ok: true,
            result: rpcResult === undefined ? null : rpcResult,
          };
          const serializedReply = JSON.stringify(replyPayload);
          if (Buffer.byteLength(serializedReply, "utf8") > maxOutputBytes) {
            throw new SpaceActionExecutionError(
              "SPACE_ACTION_OUTPUT_TOO_LARGE",
              `SPACE_ACTION_OUTPUT_TOO_LARGE: RPC response exceeds maximum size of ${maxOutputBytes} bytes`,
            );
          }
          writeToChild(replyPayload);
        } catch (error) {
          const formatted = formatErrorWithCode(error);
          writeToChild({
            type: "rpc_result",
            id,
            ok: false,
            code: formatted.code,
            error: formatted.message,
          });
        }
      };

      const handleStdoutLine = (line: string): void => {
        if (settled || !line.trim()) return;
        if (Buffer.byteLength(line, "utf8") > maxOutputBytes) {
          finishReject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_OUTPUT_TOO_LARGE",
              `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action output exceeds ${maxOutputBytes} bytes`,
            ),
          );
          return;
        }

        let msg: unknown;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!isRecord(msg) || msg.__muse_rpc !== channelToken) {
          return;
        }

        if (msg.type === "rpc") {
          const id = typeof msg.id === "number" ? msg.id : -1;
          const method = typeof msg.method === "string" ? msg.method : "";
          const args = isRecord(msg.args) ? msg.args : {};
          rpcChain = rpcChain.then(() => handleRpc(id, method, args));
        } else if (msg.type === "done") {
          rpcChain = rpcChain.then(() => {
            finishResolve({
              result: msg.result ?? null,
              stateMutated: invocation.stateMutated,
              ...(invocation.stateMutated
                ? {
                    state: invocation.latestState,
                    stateUpdatedAt: invocation.latestStateUpdatedAt,
                  }
                : {}),
              emittedEvents: invocation.emittedEvents,
            });
          });
        } else if (msg.type === "error") {
          const code =
            typeof msg.code === "string" && msg.code.trim()
              ? msg.code.trim()
              : "SPACE_ACTION_ERROR";
          const message =
            typeof msg.message === "string" && msg.message.trim()
              ? msg.message.trim()
              : "Space action failed";
          const fullMessage = message.includes(code)
            ? message
            : `${code}: ${message}`;
          rpcChain = rpcChain.then(() => {
            finishReject(new SpaceActionExecutionError(code, fullMessage));
          });
        }
      };

      child.stdout.on("data", (chunk: Buffer) => {
        if (settled) return;
        totalStdoutBytes += chunk.length;
        if (totalStdoutBytes > maxTotalStdoutBytes) {
          finishReject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_OUTPUT_TOO_LARGE",
              `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action stdout exceeded ${maxTotalStdoutBytes} bytes`,
            ),
          );
          return;
        }

        stdoutLineBytes += chunk.length;
        const decoded = stdoutDecoder.write(chunk);
        stdoutLineBuffer += decoded;

        let nl = stdoutLineBuffer.indexOf("\n");
        if (nl === -1 && stdoutLineBytes > maxOutputBytes) {
          finishReject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_OUTPUT_TOO_LARGE",
              `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action output exceeds ${maxOutputBytes} bytes`,
            ),
          );
          return;
        }
        while (nl !== -1) {
          const line = stdoutLineBuffer.slice(0, nl);
          stdoutLineBuffer = stdoutLineBuffer.slice(nl + 1);
          stdoutLineBytes = Buffer.byteLength(stdoutLineBuffer, "utf8");
          handleStdoutLine(line);
          if (settled) return;
          nl = stdoutLineBuffer.indexOf("\n");
        }
      });

      child.on("close", (code, signal) => {
        if (settled) return;
        const tail = stdoutLineBuffer + stdoutDecoder.end();
        if (tail.trim()) {
          handleStdoutLine(tail);
        }
        rpcChain = rpcChain.then(() => {
          if (settled) return;
          const detail = stderrText.trim();
          finishReject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_CRASHED",
              `SPACE_ACTION_CRASHED: Action process exited unexpectedly (code=${String(code)}, signal=${String(signal)})${detail ? `: ${detail.slice(0, 400)}` : ""}`,
            ),
          );
        });
      });

      writeToChild({
        type: "init",
        token: channelToken,
        code: options.code,
        input: options.input,
        artifact: {
          id: options.artifact.id,
          title: options.artifact.title,
          fileName: options.artifact.fileName,
          mimeType: options.artifact.mimeType,
        },
      });
    });
  } finally {
    releaseSlot();
  }
}
