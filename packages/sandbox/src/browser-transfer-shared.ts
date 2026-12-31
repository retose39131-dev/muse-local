import type { BrowserActionsHost } from "./browser-capture-actions.js";

export function resolveTransferRunId(
  host: BrowserActionsHost,
  requested: string | undefined,
  fallback: string,
): string {
  const trimmed = requested?.trim();
  if (trimmed) return trimmed;
  return host.getActiveRunId() ?? fallback;
}
