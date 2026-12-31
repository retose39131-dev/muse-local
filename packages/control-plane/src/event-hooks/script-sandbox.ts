import { randomUUID } from "node:crypto";
import {
  EVENT_HOOK_POLICY_DOMAIN,
  type EventHookDetectedItem,
  type SandboxReadFileResult,
} from "@muse/shared";
import type { SandboxClientLike } from "../sandbox/client.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import {
  detectPromptInjection,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import type { EventHookRow } from "./mapper.js";
import {
  HOOK_STATE_DIR,
  MAX_SCRIPT_HOOK_TIMEOUT_MS,
  SAFE_HOOK_ID_RE,
  assertSafeScriptPath,
  resolveScriptInterpreter,
  shellEscape,
} from "./script-path.js";
import {
  MAX_SCRIPT_HOOK_STATE_BYTES,
  ScriptHookExecutionError,
  parseScriptHookProtocol,
  type ParsedScriptHookProtocol,
} from "./script-protocol.js";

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
