import { createHash } from "node:crypto";
import {
  MAX_EVENT_HOOK_SEEN_IDS,
  type EventHookDetectedItem,
} from "@muse/shared";

export const MAX_SCRIPT_HOOK_STATE_BYTES = 256 * 1024;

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
