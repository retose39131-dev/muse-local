import path from "node:path";
import {
  EVENT_HOOK_SCRIPT_COMMANDS,
  isSafeEventHookScriptPath,
  type EventHookScriptCommand,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { SandboxClientLike } from "../sandbox/client.js";

export const MAX_SCRIPT_HOOK_TIMEOUT_MS = 30_000;
export const HOOK_STATE_DIR = "hooks/state";
export const SAFE_HOOK_ID_RE = /^[A-Za-z0-9._-]+$/;

const EXTENSION_INTERPRETERS: Readonly<Record<string, EventHookScriptCommand>> =
  {
    ".js": "node",
    ".mjs": "node",
    ".cjs": "node",
    ".py": "python3",
    ".sh": "bash",
  };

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
