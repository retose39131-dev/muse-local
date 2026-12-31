export interface SlashStatusRow {
  key: string;
  label: string;
  value: string;
  emphasized?: boolean;
}

export interface ParsedSlashStatus {
  rows: SlashStatusRow[];
}

const KNOWN_STATUS_KEYS = new Set([
  "model",
  "total_input_tokens",
  "total_output_tokens",
  "total_tokens",
  "session_input_tokens",
  "session_output_tokens",
  "session_tokens",
  "session_subagent_input_tokens",
  "session_subagent_output_tokens",
  "subagent_tokens",
  "session_aggregate_input_tokens",
  "session_aggregate_output_tokens",
  "context_used",
  "context_window",
  "context_percent",
  "context_available",
  "usage",
  "cost",
]);

const NUMERIC_TOKEN_KEYS = new Set([
  "total_input_tokens",
  "total_output_tokens",
  "total_tokens",
  "session_input_tokens",
  "session_output_tokens",
  "session_tokens",
  "session_subagent_input_tokens",
  "session_subagent_output_tokens",
  "subagent_tokens",
  "session_aggregate_input_tokens",
  "session_aggregate_output_tokens",
  "context_used",
  "context_window",
  "context_available",
]);

function isNonNegativeInt(value: string | undefined): value is string {
  return value !== undefined && /^\d+$/.test(value);
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function formatUsagePercent(
  rawPercent: string | undefined,
  used: string,
  windowSize: string,
): string {
  const numeric = rawPercent
    ? Number.parseFloat(rawPercent.replace("%", ""))
    : Number.NaN;
  if (Number.isFinite(numeric)) {
    return `${clampPercent(numeric)}%`;
  }
  const u = Number(used);
  const w = Number(windowSize);
  if (Number.isFinite(u) && Number.isFinite(w) && w > 0) {
    return `${clampPercent((u / w) * 100)}%`;
  }
  return "0%";
}

/**
 * Parses a Control Plane `/status` key=value transcript reply into structured
 * display rows matching Cloud Muse's two-column status card.
 */
export function parseSlashStatusMessage(content: string): ParsedSlashStatus | null {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 4) return null;

  const map = new Map<string, string>();
  for (const line of lines) {
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) return null;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    if (!KNOWN_STATUS_KEYS.has(key) || value.length === 0) return null;
    if (NUMERIC_TOKEN_KEYS.has(key) && !isNonNegativeInt(value)) return null;
    map.set(key, value);
  }

  const model = map.get("model");
  const contextUsed = map.get("context_used");
  const contextWindow = map.get("context_window");
  const usage = map.get("usage");
  if (
    !model ||
    !isNonNegativeInt(contextUsed) ||
    !isNonNegativeInt(contextWindow) ||
    (usage !== "on" && usage !== "off")
  ) {
    return null;
  }

  const rows: SlashStatusRow[] = [
    { key: "model", label: "Model", value: model, emphasized: true },
  ];

  const hasBreakdown =
    map.has("total_input_tokens") &&
    map.has("total_output_tokens") &&
    map.has("session_input_tokens") &&
    map.has("session_output_tokens");

  if (hasBreakdown) {
    rows.push(
      { key: "total_input_tokens", label: "Total input tokens", value: map.get("total_input_tokens")! },
      { key: "total_output_tokens", label: "Total output tokens", value: map.get("total_output_tokens")! },
      { key: "session_input_tokens", label: "Session input tokens", value: map.get("session_input_tokens")! },
      { key: "session_output_tokens", label: "Session output tokens", value: map.get("session_output_tokens")! },
      {
        key: "session_subagent_input_tokens",
        label: "Session subagent input tokens",
        value: map.get("session_subagent_input_tokens") ?? "0",
      },
      {
        key: "session_subagent_output_tokens",
        label: "Session subagent output tokens",
        value: map.get("session_subagent_output_tokens") ?? "0",
      },
      {
        key: "session_aggregate_input_tokens",
        label: "Session aggregate input tokens",
        value: map.get("session_aggregate_input_tokens") ?? map.get("session_input_tokens")!,
      },
      {
        key: "session_aggregate_output_tokens",
        label: "Session aggregate output tokens",
        value: map.get("session_aggregate_output_tokens") ?? map.get("session_output_tokens")!,
      },
    );
  } else {
    if (map.has("total_tokens")) {
      rows.push({ key: "total_tokens", label: "Total tokens", value: map.get("total_tokens")! });
    }
    if (map.has("session_tokens")) {
      rows.push({ key: "session_tokens", label: "Session tokens", value: map.get("session_tokens")! });
    }
    if (map.has("subagent_tokens")) {
      rows.push({ key: "subagent_tokens", label: "Subagent tokens", value: map.get("subagent_tokens")! });
    }
  }

  rows.push(
    { key: "context_used", label: "Context used tokens", value: contextUsed },
    { key: "context_window", label: "Context window tokens", value: contextWindow },
    {
      key: "context_usage",
      label: "Context usage",
      value: formatUsagePercent(map.get("context_percent"), contextUsed, contextWindow),
      emphasized: true,
    },
    { key: "usage", label: "Usage", value: usage, emphasized: true },
  );

  return { rows };
}
