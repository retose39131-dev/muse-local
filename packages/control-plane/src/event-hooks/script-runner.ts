import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import {
  EVENT_HOOK_POLICY_DOMAIN,
  EVENT_HOOK_SCRIPT_COMMANDS,
  MAX_EVENT_HOOK_SEEN_IDS,
  isSafeEventHookScriptPath,
  type EventHookDetectedItem,
  type EventHookScriptCommand,
  type SandboxReadFileResult,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import {
  detectPromptInjection,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  formatEventHookNotifyBody,
  formatUntrustedEventHookPayloadBlock,
} from "./baseline.js";
import type { EventHookRow } from "./mapper.js";

export const MAX_SCRIPT_HOOK_TIMEOUT_MS = 30_000;
export const MAX_SCRIPT_HOOK_STATE_BYTES = 256 * 1024;
const HOOK_STATE_DIR = "hooks/state";
const SAFE_HOOK_ID_RE = /^[A-Za-z0-9._-]+$/;

const EXTENSION_INTERPRETERS: Readonly<Record<string, EventHookScriptCommand>> =
  {
    ".js": "node",
    ".mjs": "node",
    ".cjs": "node",
    ".py": "python3",
    ".sh": "bash",
  };

export class ScriptHookExecutionError extends Error {
  readonly code: string;
  readonly stdout: string | null;
  readonly stderr: string | null;
  readonly statePreview?: unknown;

  constructor(
    code: string,
    message: string,
    details: {
      stdout?: string | null;
      stderr?: string | null;
      statePreview?: unknown;
    } = {},
  ) {
    super(message);
    this.name = "ScriptHookExecutionError";
    this.code = code;
    this.stdout = details.stdout ?? null;
    this.stderr = details.stderr ?? null;
    this.statePreview = details.statePreview;
  }
}

export interface ParsedScriptHookProtocol {
  decision: "silent" | "wake";
  summary: string | null;
  items: EventHookDetectedItem[];
  state?: Record<string, unknown>;
  stateSerialized: string | null;
  retryAfterSeconds: number | null;
}

export interface ScriptHookExecutionOptions {
  row: EventHookRow;
  dryRun: boolean;
  sandboxClient?: SandboxClientLike;
  sentinel: SentinelService;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ScriptHookExecutionResult {
  decision: "silent" | "wake";
  summary: string | null;
  items: EventHookDetectedItem[];
  state?: Record<string, unknown>;
  stateSerialized: string | null;
  statePreview?: unknown;
  retryAfterSeconds: number | null;
  stdout: string;
  stderr: string;
  promptInjection: PromptInjectionDetection;
}

export function scriptHookStatePath(hookId: string): string | null {
  const trimmed = hookId.trim();
  return SAFE_HOOK_ID_RE.test(trimmed)
    ? `${HOOK_STATE_DIR}/${trimmed}.json`
    : null;
}

export function cleanupScriptHookStateFile(
  sandboxClient: SandboxClientLike | undefined,
  hookId: string,
): void {
  if (
    !sandboxClient?.isConfigured() ||
    typeof sandboxClient.deleteFile !== "function"
  ) {
    return;
  }
  const statePath = scriptHookStatePath(hookId);
  if (!statePath) return;
  try {
    void Promise.resolve(sandboxClient.deleteFile(statePath)).catch(() => {});
  } catch {
    // Best-effort cleanup of Sandbox script state file.
  }
}

export function shellEscape(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function assertSafeScriptPath(
  scriptPath: string | null | undefined,
): string {
  if (typeof scriptPath !== "string" || !isSafeEventHookScriptPath(scriptPath)) {
    throw new AppError(
      400,
      "INVALID_SCRIPT_PATH",
      "Script path must be a safe relative workspace path without '..', leading '/', backslashes, or control characters",
    );
  }
  return scriptPath.trim();
}

export function resolveScriptInterpreter(
  scriptPath: string,
  explicitCommand?: string | null,
): EventHookScriptCommand {
  if (explicitCommand !== undefined && explicitCommand !== null && explicitCommand.trim()) {
    const trimmed = explicitCommand.trim();
    if ((EVENT_HOOK_SCRIPT_COMMANDS as readonly string[]).includes(trimmed)) {
      return trimmed as EventHookScriptCommand;
    }
    throw new AppError(
      400,
      "UNSUPPORTED_SCRIPT_INTERPRETER",
      `Unsupported scriptCommand "${trimmed}"; allowed interpreters are: ${EVENT_HOOK_SCRIPT_COMMANDS.join(", ")}`,
    );
  }
  const ext = path.posix.extname(scriptPath.trim()).toLowerCase();
  const inferred = EXTENSION_INTERPRETERS[ext];
  if (!inferred) {
    throw new AppError(
      400,
      "UNSUPPORTED_SCRIPT_INTERPRETER",
      `Cannot infer script interpreter from extension "${ext || "(none)"}"; specify scriptCommand (${EVENT_HOOK_SCRIPT_COMMANDS.join(", ")}) or use .js/.mjs/.cjs/.py/.sh`,
    );
  }
  return inferred;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function trimOptionalText(value: unknown, maxLen: number): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function sanitizeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1_000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeScriptItems(raw: unknown): EventHookDetectedItem[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ScriptHookExecutionError(
      "SCRIPT_PROTOCOL_ERROR",
      "SCRIPT_PROTOCOL_ERROR: 'items' must be an array",
    );
  }
  const seen = new Set<string>();
  const items: EventHookDetectedItem[] = [];
  for (const entry of raw.slice(0, MAX_EVENT_HOOK_SEEN_IDS)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id =
      trimOptionalText(record.id, 240) ??
      sha256(JSON.stringify(record)).slice(0, 16);
    if (seen.has(id)) continue;
    seen.add(id);
    const title = trimOptionalText(record.title, 240);
    const url = sanitizeHttpUrl(record.url);
    const summary = trimOptionalText(record.summary, 400);
    const publishedAt = trimOptionalText(record.publishedAt, 100);
    items.push({
      id,
      title,
      url,
      summary,
      ...(publishedAt ? { publishedAt } : {}),
    });
  }
  return items;
}

export function parseScriptHookProtocol(stdout: string): ParsedScriptHookProtocol {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const lastLine = lines[lines.length - 1];
  if (!lastLine) {
    throw new ScriptHookExecutionError(
      "SCRIPT_PROTOCOL_ERROR",
      "SCRIPT_PROTOCOL_ERROR: Script produced no JSON output on stdout",
      { stdout },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(lastLine);
  } catch (error) {
    throw new ScriptHookExecutionError(
      "SCRIPT_PROTOCOL_ERROR",
      `SCRIPT_PROTOCOL_ERROR: Last stdout line is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
      { stdout },
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ScriptHookExecutionError(
      "SCRIPT_PROTOCOL_ERROR",
      "SCRIPT_PROTOCOL_ERROR: Script JSON output must be an object",
      { stdout },
    );
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.decision !== "silent" && obj.decision !== "wake") {
    throw new ScriptHookExecutionError(
      "SCRIPT_PROTOCOL_ERROR",
      'SCRIPT_PROTOCOL_ERROR: Script JSON output must include decision: "silent" | "wake"',
      { stdout },
    );
  }
  const summary = trimOptionalText(obj.summary, 2_000);
  const items = normalizeScriptItems(obj.items);

  let state: Record<string, unknown> | undefined;
  let stateSerialized: string | null = null;
  if (obj.state !== undefined) {
    if (!obj.state || typeof obj.state !== "object" || Array.isArray(obj.state)) {
      throw new ScriptHookExecutionError(
        "SCRIPT_PROTOCOL_ERROR",
        "SCRIPT_PROTOCOL_ERROR: 'state' must be a JSON object",
        { stdout },
      );
    }
    state = obj.state as Record<string, unknown>;
    stateSerialized = JSON.stringify(state, null, 2);
    if (Buffer.byteLength(stateSerialized, "utf8") > MAX_SCRIPT_HOOK_STATE_BYTES) {
      throw new ScriptHookExecutionError(
        "SCRIPT_STATE_TOO_LARGE",
        "SCRIPT_STATE_TOO_LARGE: Script state exceeds 256 KB limit",
        { stdout },
      );
    }
  }

  let retryAfterSeconds: number | null = null;
  if (obj.retryAfterSeconds !== undefined && obj.retryAfterSeconds !== null) {
    if (
      typeof obj.retryAfterSeconds !== "number" ||
      !Number.isFinite(obj.retryAfterSeconds) ||
      obj.retryAfterSeconds <= 0
    ) {
      throw new ScriptHookExecutionError(
        "SCRIPT_PROTOCOL_ERROR",
        "SCRIPT_PROTOCOL_ERROR: 'retryAfterSeconds' must be a positive number",
        { stdout },
      );
    }
    retryAfterSeconds = obj.retryAfterSeconds;
  }

  return {
    decision: obj.decision,
    summary,
    items,
    ...(state !== undefined ? { state } : {}),
    stateSerialized,
    retryAfterSeconds,
  };
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return (
    Boolean(signal?.aborted) ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function tryReadStateFile(
  sandboxClient: SandboxClientLike,
  filePath: string,
  signal?: AbortSignal,
): Promise<SandboxReadFileResult | null> {
  try {
    return await sandboxClient.readFile(filePath, { signal });
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    return null;
  }
}

async function deleteStateFile(
  sandboxClient: SandboxClientLike,
  statePath: string,
): Promise<void> {
  try {
    if (typeof sandboxClient.deleteFile === "function") {
      await sandboxClient.deleteFile(statePath);
      return;
    }
    await sandboxClient.runShell(`rm -f ${shellEscape(`./${statePath}`)}`, {
      timeoutMs: 5_000,
    });
  } catch {
    // Best-effort cleanup of state file.
  }
}

async function restoreOrDeleteLiveState(
  sandboxClient: SandboxClientLike,
  liveStatePath: string,
  previous: SandboxReadFileResult | null,
): Promise<void> {
  try {
    if (
      previous !== null &&
      !previous.truncated &&
      previous.size <= MAX_SCRIPT_HOOK_STATE_BYTES
    ) {
      await sandboxClient.writeFile(liveStatePath, previous.content);
      return;
    }
    await deleteStateFile(sandboxClient, liveStatePath);
  } catch {
    // Best-effort state rollback after oversized write.
  }
}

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

export async function executeScriptEventHook(
  options: ScriptHookExecutionOptions,
): Promise<ScriptHookExecutionResult> {
  const { row, dryRun, sandboxClient, sentinel, signal } = options;
  if (!sandboxClient || !sandboxClient.isConfigured()) {
    throw new ScriptHookExecutionError(
      "SANDBOX_UNAVAILABLE",
      "SANDBOX_UNAVAILABLE: Sandbox is not configured for scripted Event Hooks",
    );
  }
  if (!SAFE_HOOK_ID_RE.test(row.id)) {
    throw new ScriptHookExecutionError(
      "INVALID_HOOK_ID",
      "INVALID_HOOK_ID: Event Hook id is not safe for state file paths",
    );
  }

  const safeScriptPath = assertSafeScriptPath(row.scriptPath);
  const interpreter = resolveScriptInterpreter(safeScriptPath, row.scriptCommand);
  const liveStatePath = `${HOOK_STATE_DIR}/${row.id}.json`;
  const tempStatePath = `${HOOK_STATE_DIR}/.dry-run-${row.id}-${randomUUID()}.json`;
  const stateFilePath = dryRun ? tempStatePath : liveStatePath;

  const proxyRunId = `event-hook:${row.id}:${randomUUID()}`;
  const proxyAuth =
    typeof sentinel.issueRunProxyToken === "function"
      ? sentinel.issueRunProxyToken(proxyRunId, {
          client: "hook",
          policyDomain: EVENT_HOOK_POLICY_DOMAIN,
          sourceKind: "event_hook",
          sourceId: row.id,
          sourceName: formatEventHookSourceName(row.name),
          threadId: row.threadId,
        })
      : undefined;

  try {
    const existingLiveState = await tryReadStateFile(
      sandboxClient,
      liveStatePath,
      signal,
    );
    if (
      dryRun &&
      existingLiveState !== null &&
      !existingLiveState.truncated &&
      existingLiveState.size <= MAX_SCRIPT_HOOK_STATE_BYTES
    ) {
      await sandboxClient.writeFile(tempStatePath, existingLiveState.content, {
        signal,
      });
    }

    const envPairs: Array<[string, string]> = [
      ["MUSE_HOOK_ID", row.id],
      ["MUSE_HOOK_NAME", row.name],
      ["MUSE_HOOK_DRY_RUN", dryRun ? "1" : "0"],
      ["MUSE_HOOK_STATE_FILE", stateFilePath],
    ];
    if (row.url && row.url.trim().length > 0) {
      envPairs.push(["MUSE_HOOK_URL", row.url.trim()]);
    }
    const envPrefix = envPairs
      .map(([key, value]) => `${key}=${shellEscape(value)}`)
      .join(" ");
    const command = `mkdir -p ${HOOK_STATE_DIR} && ${envPrefix} exec ${interpreter} ${shellEscape(`./${safeScriptPath}`)}`;
    const timeoutMs = Math.min(
      Math.max(options.timeoutMs ?? MAX_SCRIPT_HOOK_TIMEOUT_MS, 1_000),
      MAX_SCRIPT_HOOK_TIMEOUT_MS,
    );

    const shellResult = await sandboxClient.runShell(command, {
      timeoutMs,
      ...(proxyAuth ? { proxyAuth } : {}),
      signal,
    });

    const afterStateFile = await tryReadStateFile(
      sandboxClient,
      stateFilePath,
      signal,
    );
    const directStateOversized = Boolean(
      afterStateFile &&
        (afterStateFile.size > MAX_SCRIPT_HOOK_STATE_BYTES ||
          afterStateFile.truncated),
    );
    if (directStateOversized && !dryRun) {
      await restoreOrDeleteLiveState(
        sandboxClient,
        liveStatePath,
        existingLiveState,
      );
    }

    if (shellResult.timedOut) {
      throw new ScriptHookExecutionError(
        "SCRIPT_TIMEOUT",
        `SCRIPT_TIMEOUT: Scripted Event Hook timed out after ${timeoutMs}ms`,
        { stdout: shellResult.stdout, stderr: shellResult.stderr },
      );
    }
    if (shellResult.exitCode !== 0) {
      const stderrSnippet = shellResult.stderr.trim().slice(0, 400);
      throw new ScriptHookExecutionError(
        "SCRIPT_EXIT_ERROR",
        `SCRIPT_EXIT_ERROR: Script exited with code ${shellResult.exitCode === null ? "null" : shellResult.exitCode}${stderrSnippet ? `: ${stderrSnippet}` : ""}`,
        { stdout: shellResult.stdout, stderr: shellResult.stderr },
      );
    }
    if (directStateOversized) {
      throw new ScriptHookExecutionError(
        "SCRIPT_STATE_TOO_LARGE",
        "SCRIPT_STATE_TOO_LARGE: Script state file exceeds 256 KB limit",
        { stdout: shellResult.stdout, stderr: shellResult.stderr },
      );
    }

    let parsed: ParsedScriptHookProtocol;
    try {
      parsed = parseScriptHookProtocol(shellResult.stdout);
    } catch (error) {
      if (error instanceof ScriptHookExecutionError) {
        const message =
          shellResult.truncated && error.code === "SCRIPT_PROTOCOL_ERROR"
            ? `SCRIPT_OUTPUT_TRUNCATED: Script stdout was truncated before valid JSON protocol line (${error.message})`
            : error.message;
        throw new ScriptHookExecutionError(
          shellResult.truncated && error.code === "SCRIPT_PROTOCOL_ERROR"
            ? "SCRIPT_OUTPUT_TRUNCATED"
            : error.code,
          message,
          { stdout: shellResult.stdout, stderr: shellResult.stderr },
        );
      }
      throw error;
    }

    let statePreview: unknown = undefined;
    if (dryRun) {
      if (parsed.state !== undefined) {
        statePreview = parsed.state;
      } else if (afterStateFile !== null) {
        try {
          statePreview = JSON.parse(afterStateFile.content);
        } catch {
          statePreview = afterStateFile.content;
        }
      }
    }

    const promptInjection = detectPromptInjection(
      JSON.stringify({ summary: parsed.summary, items: parsed.items }),
    );

    return {
      decision: parsed.decision,
      summary: parsed.summary,
      items: parsed.items,
      ...(parsed.state !== undefined ? { state: parsed.state } : {}),
      stateSerialized: parsed.stateSerialized,
      ...(statePreview !== undefined ? { statePreview } : {}),
      retryAfterSeconds: parsed.retryAfterSeconds,
      stdout: shellResult.stdout,
      stderr: shellResult.stderr,
      promptInjection,
    };
  } finally {
    if (dryRun) {
      await deleteStateFile(sandboxClient, tempStatePath);
    }
    if (proxyAuth && typeof sentinel.revokeRunProxyToken === "function") {
      sentinel.revokeRunProxyToken(proxyRunId);
    }
  }
}
