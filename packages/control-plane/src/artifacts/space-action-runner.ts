import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import type { ArtifactDto } from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SentinelService } from "../sentinel/service.js";
import type { SpaceDbManager } from "./space-db.js";
import type { SpaceStateStore } from "./space-state-store.js";

export const DEFAULT_SPACE_ACTION_TIMEOUT_MS = 5_000;
export const DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES = 512 * 1024;
export const DEFAULT_SPACE_ACTION_MAX_RPC_CALLS = 64;
export const MAX_SPACE_ACTION_EMITTED_EVENTS = 16;
export const MAX_SPACE_ACTION_INFERENCE_CALLS = 2;
export const MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS = 1_024;

const MAX_STDERR_BYTES = 16 * 1024;
const MAX_INFERENCE_PROMPT_CHARS = 32_768;

const BLOCKED_SPACE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "invoke_space_action",
  "artifact_invoke_action",
  "create_fullstack_space",
  "artifact_create_web_fullstack",
  "create_space",
  "create_document",
  "update_artifact",
  "delete_artifact",
  "publish_artifact",
  "sandbox_exec",
  "sandbox_shell",
  "sandbox_write_file",
  "sandbox_edit_file",
  "sandbox_delete_file",
  "sandbox_move_file",
  "sandbox_reset",
  "write_system_file",
  "update_system_file",
  "patch_system_file",
  "run_subagent",
  "spawn_subagent",
  "subagent",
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

type LlmGatewayWithOptionalComplete = LlmGateway & {
  complete?: (
    prompt: string,
    opts?: SpaceActionInferenceOptions,
  ) => Promise<string | { text: string }>;
};

export interface RunSpaceActionOptions {
  artifact: Pick<ArtifactDto, "id" | "title" | "fileName" | "mimeType">;
  code: string;
  input: Record<string, unknown>;
  spaceDb: SpaceDbManager;
  spaceStates: SpaceStateStore;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  llmGateway?: LlmGatewayWithOptionalComplete;
  models?: ModelSettingsService;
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

  constructor(code: string, message: string) {
    super(message);
    this.name = "SpaceActionExecutionError";
    this.code = code;
  }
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

function isBlockedSpaceTool(toolName: string): boolean {
  const normalized = toolName.trim().toLowerCase();
  if (BLOCKED_SPACE_TOOL_NAMES.has(normalized)) return true;
  if (normalized.startsWith("delete_") || normalized.endsWith("_delete")) {
    return true;
  }
  return false;
}

/**
 * Child-process bootstrap executed under `node --permission --no-addons -e`.
 * Captures the JSON-RPC stdio handles up front, neutralizes direct network and
 * escape primitives before evaluating user code, redirects console/stdout away
 * from the JSON-RPC pipe, and exposes only the structured `ctx` bridge.
 */
const BOOTSTRAP_SCRIPT = String.raw`
"use strict";
(() => {
  const ipcStdin = process.stdin;
  const ipcWrite = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  const Module = require("node:module");
  const originalLoad = Module._load;

  const blockedNetwork = () => {
    const err = new Error("NETWORK_DISABLED: Direct network access is blocked inside Space actions");
    err.code = "NETWORK_DISABLED";
    throw err;
  };

  // Neutralize network primitives on built-in modules (covers both CJS and ESM dynamic import).
  try {
    const net = require("node:net");
    net.connect = net.createConnection = net.createServer = blockedNetwork;
    if (net.Socket && net.Socket.prototype) {
      net.Socket.prototype.connect = blockedNetwork;
    }
  } catch {}
  try {
    const tls = require("node:tls");
    tls.connect = tls.createServer = blockedNetwork;
    if (tls.TLSSocket && tls.TLSSocket.prototype) {
      tls.TLSSocket.prototype.connect = blockedNetwork;
    }
  } catch {}
  try {
    const http = require("node:http");
    http.request = http.get = http.createServer = blockedNetwork;
  } catch {}
  try {
    const https = require("node:https");
    https.request = https.get = https.createServer = blockedNetwork;
  } catch {}
  try {
    const http2 = require("node:http2");
    http2.connect = http2.createServer = http2.createSecureServer = blockedNetwork;
  } catch {}
  try {
    const dgram = require("node:dgram");
    dgram.createSocket = blockedNetwork;
    if (dgram.Socket && dgram.Socket.prototype) {
      dgram.Socket.prototype.bind = blockedNetwork;
      dgram.Socket.prototype.send = blockedNetwork;
      dgram.Socket.prototype.connect = blockedNetwork;
    }
  } catch {}
  try {
    const dns = require("node:dns");
    for (const k of ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "resolveAny", "resolveCname", "resolveMx", "resolveNs", "resolvePtr", "resolveSoa", "resolveSrv", "resolveTxt", "reverse"]) {
      if (typeof dns[k] === "function") dns[k] = blockedNetwork;
    }
    if (dns.promises) {
      for (const k of Object.keys(dns.promises)) {
        if (typeof dns.promises[k] === "function") dns.promises[k] = blockedNetwork;
      }
    }
  } catch {}

  const BLOCKED_MODULES = new Set([
    "http", "https", "http2", "net", "tls", "dgram", "dns", "dns/promises",
    "child_process", "worker_threads", "cluster", "vm", "v8",
    "inspector", "inspector/promises", "module", "repl",
    "diagnostics_channel", "async_hooks",
  ]);

  Module._load = function (request, parent, isMain) {
    const normalized = String(request).replace(/^node:/, "");
    if (BLOCKED_MODULES.has(normalized) || normalized.startsWith("inspector/")) {
      const err = new Error("MODULE_BLOCKED: Module \"" + request + "\" is disabled inside Space actions");
      err.code = "MODULE_BLOCKED";
      throw err;
    }
    return originalLoad.apply(this, arguments);
  };

  for (const key of ["fetch", "WebSocket", "EventSource"]) {
    try {
      Object.defineProperty(globalThis, key, {
        value: blockedNetwork,
        writable: false,
        configurable: false,
      });
    } catch {}
  }

  for (const procKey of ["getBuiltinModule", "binding", "dlopen", "kill", "abort", "exit", "reallyExit"]) {
    try {
      Object.defineProperty(process, procKey, {
        value: () => {
          const err = new Error("PROCESS_API_BLOCKED: process." + procKey + " is disabled inside Space actions");
          err.code = "PROCESS_API_BLOCKED";
          throw err;
        },
        writable: false,
        configurable: false,
      });
    } catch {}
  }

  // Keep stdout strictly reserved for JSON-RPC frames.
  const formatLogArgs = (args) =>
    args.map((arg) => {
      if (typeof arg === "string") return arg;
      try { return JSON.stringify(arg); } catch { return String(arg); }
    }).join(" ") + "\n";

  const writeStderrLog = (...args) => {
    try { errWrite(formatLogArgs(args)); } catch {}
  };
  const safeConsole = Object.freeze({
    log: writeStderrLog,
    info: writeStderrLog,
    debug: writeStderrLog,
    warn: writeStderrLog,
    error: writeStderrLog,
    dir: writeStderrLog,
    table: writeStderrLog,
  });
  try {
    Object.defineProperty(globalThis, "console", {
      value: safeConsole,
      writable: false,
      configurable: false,
    });
  } catch {}
  try {
    process.stdout.write = (...args) => {
      writeStderrLog(...args);
      return true;
    };
  } catch {}

  let channelToken = null;
  let nextRpcId = 1;
  const pending = new Map();
  const inFlight = new Set();
  let unhandledError = null;
  let started = false;

  process.on("unhandledRejection", (reason) => {
    if (!unhandledError) unhandledError = reason;
  });

  function sendFrame(payload) {
    ipcWrite(JSON.stringify({ __muse_rpc: channelToken, ...payload }) + "\n");
  }

  function callRpc(method, args) {
    const id = nextRpcId++;
    const promise = new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    inFlight.add(promise);
    const cleanup = () => inFlight.delete(promise);
    promise.then(cleanup, cleanup);
    sendFrame({ type: "rpc", id, method, args });
    return promise;
  }

  function compileAction(code) {
    const outerParams = [
      "fetch", "http", "https", "net", "tls", "dgram", "dns",
      "process", "console",
    ];
    const outerArgs = [
      blockedNetwork,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      safeConsole,
    ];
    const buildInner = (body) => {
      const factory = new Function(
        ...outerParams,
        "\"use strict\";\nreturn async function (ctx, input) {\n" + body + "\n};",
      );
      return factory(...outerArgs);
    };
    const trimmed = String(code).trim();
    const exprCandidate = trimmed.replace(/;+\s*$/, "");
    if (exprCandidate.length > 0) {
      try {
        return buildInner("return (\n" + exprCandidate + "\n);");
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
      }
    }
    return buildInner(String(code));
  }

  async function runInit(msg) {
    channelToken = msg.token;
    const ctx = Object.freeze({
      artifact: Object.freeze({ ...(msg.artifact || {}) }),
      db: Object.freeze({
        query: (sql, params) => callRpc("db.query", { sql, params }),
        get: (sql, params) => callRpc("db.get", { sql, params }),
        run: (sql, params) => callRpc("db.run", { sql, params }),
        exec: (sql) => callRpc("db.exec", { sql }),
      }),
      state: Object.freeze({
        get: () => callRpc("state.get", {}),
        set: (state) => callRpc("state.set", { state }),
        patch: (patch) => callRpc("state.patch", { patch }),
      }),
      emit: (event, payload) => callRpc("emit", { event, payload }),
      tool: (name, params) => callRpc("tool", { name, params }),
      inference: (prompt, opts) => callRpc("inference", { prompt, opts }),
    });

    try {
      const fn = compileAction(msg.code);
      const result = await fn(
        ctx,
        msg.input && typeof msg.input === "object" ? msg.input : {},
      );
      while (inFlight.size > 0) {
        await Promise.allSettled([...inFlight]);
      }
      if (unhandledError) {
        throw unhandledError;
      }
      let serializedResult;
      try {
        serializedResult = result === undefined ? null : JSON.parse(JSON.stringify(result));
      } catch {
        throw new Error("SPACE_ACTION_RESULT_UNSERIALIZABLE: Action return value must be JSON-serializable");
      }
      sendFrame({ type: "done", result: serializedResult });
    } catch (err) {
      const code = err && typeof err === "object" && typeof err.code === "string"
        ? err.code
        : (err && typeof err === "object" && typeof err.name === "string" ? err.name : "SPACE_ACTION_ERROR");
      const message = err instanceof Error ? (err.message || err.name) : String(err);
      sendFrame({ type: "error", code, message });
    } finally {
      ipcStdin.pause();
      ipcStdin.destroy();
    }
  }

  let stdinBuf = "";
  ipcStdin.setEncoding("utf8");
  ipcStdin.on("data", (chunk) => {
    stdinBuf += chunk;
    let nl = stdinBuf.indexOf("\n");
    while (nl !== -1) {
      const line = stdinBuf.slice(0, nl);
      stdinBuf = stdinBuf.slice(nl + 1);
      nl = stdinBuf.indexOf("\n");
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.type === "init" && !started) {
        started = true;
        void runInit(msg);
      } else if (msg.type === "rpc_result") {
        const entry = pending.get(msg.id);
        if (!entry) continue;
        pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          const err = new Error(msg.error || "RPC failed");
          if (typeof msg.code === "string") err.code = msg.code;
          entry.reject(err);
        }
      }
    }
  });
})();
`;

async function runSpaceInference(input: {
  prompt: string;
  opts?: SpaceActionInferenceOptions;
  llmGateway?: LlmGatewayWithOptionalComplete;
  models?: ModelSettingsService;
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
  const maxTokens = Math.max(
    1,
    Math.min(
      MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS,
      Math.floor(input.opts?.maxTokens ?? MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS),
    ),
  );
  const maxChars = maxTokens * 4;

  if (typeof input.llmGateway.complete === "function") {
    const completed = await input.llmGateway.complete(prompt, {
      ...(input.opts?.system ? { system: input.opts.system } : {}),
      maxTokens,
    });
    const text = typeof completed === "string" ? completed : completed.text;
    return text.slice(0, maxChars);
  }

  let provider = "space-stub";
  let model = "space-stub";
  if (input.models) {
    const route = input.models.resolveRoute("reasoning");
    provider = route.provider;
    model = route.model;
  }

  const messages: LlmConversationMessage[] = [];
  if (typeof input.opts?.system === "string" && input.opts.system.trim()) {
    messages.push({ role: "system", content: input.opts.system.trim() });
  }
  messages.push({ role: "user", content: prompt });

  let output = "";
  for await (const event of input.llmGateway.stream({
    role: "reasoning",
    provider,
    model,
    threadId: input.threadId ?? "main",
    runId: input.runId ?? `space_inf_${randomUUID()}`,
    step: 0,
    messages,
    signal: input.signal,
  })) {
    if (event.type === "text-delta") {
      output += event.text;
      if (output.length >= maxChars) {
        return output.slice(0, maxChars);
      }
    }
  }
  return output;
}

interface SpaceRpcSessionState {
  stateMutated: boolean;
  latestState?: Record<string, unknown>;
  latestStateUpdatedAt?: string | null;
  emittedEvents: SpaceEmittedEvent[];
  inferenceCount: number;
}

async function dispatchSpaceRpc(input: {
  id: number;
  method: string;
  args: Record<string, unknown>;
  options: RunSpaceActionOptions;
  state: SpaceRpcSessionState;
  signal: AbortSignal;
}): Promise<unknown> {
  const { id, method, args, options, state, signal } = input;
  const artifactId = options.artifact.id;

  switch (method) {
    case "db.query":
      return options.spaceDb.query(artifactId, String(args.sql ?? ""), args.params);
    case "db.get":
      return options.spaceDb.get(artifactId, String(args.sql ?? ""), args.params);
    case "db.run":
      return options.spaceDb.run(artifactId, String(args.sql ?? ""), args.params);
    case "db.exec":
      options.spaceDb.exec(artifactId, String(args.sql ?? ""));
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
      const current = await options.spaceStates.read(artifactId);
      const merged = { ...current.state, ...args.patch };
      const written = await options.spaceStates.write(artifactId, merged);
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
      state.emittedEvents.push({
        event: eventName,
        payload: args.payload ?? null,
      });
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
      if (isBlockedSpaceTool(toolName)) {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" is blocked inside Space actions`,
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
      const { decision } = options.sentinel.evaluateAndAudit(action, {
        threadId: options.threadId ?? null,
        runId: options.runId ?? null,
        toolCallId: null,
        toolName,
      });
      if (decision.effect !== "allow") {
        throw new SpaceActionExecutionError(
          "SPACE_TOOL_DENIED",
          `SPACE_TOOL_DENIED: Tool "${toolName}" denied by Sentinel (${decision.effect}: ${decision.reason})`,
        );
      }
      return await tool.execute(validation.data, {
        runId: options.runId ?? `space_action_${randomUUID()}`,
        threadId: options.threadId ?? "main",
        toolCallId: `space_rpc_${id}`,
        signal,
      });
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
    ["--permission", "--no-addons", "-e", BOOTSTRAP_SCRIPT],
    {
      env: {},
      stdio: ["pipe", "pipe", "pipe"],
    },
  );

  const session: SpaceRpcSessionState = {
    stateMutated: false,
    emittedEvents: [],
    inferenceCount: 0,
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
      reject(error);
    };

    const timer = setTimeout(() => {
      finishReject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_TIMEOUT",
          `SPACE_ACTION_TIMEOUT: Space action timed out after ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);
    timer.unref?.();

    const onExternalAbort = () => {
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

    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onExternalAbort);
    };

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
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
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
          state: session,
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
            stateMutated: session.stateMutated,
            ...(session.stateMutated
              ? {
                  state: session.latestState,
                  stateUpdatedAt: session.latestStateUpdatedAt,
                }
              : {}),
            emittedEvents: session.emittedEvents,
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
}
