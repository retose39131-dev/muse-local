export function formatBytes(size: number | null | undefined): string {
  if (size === null || size === undefined) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Compact token counts for the optional assistant usage line, for example
 * 327_900 -> "327.9k" and 741 -> "741".
 */
export function formatCompactTokens(value: number | null | undefined): string {
  const tokens = Math.max(0, Math.round(value ?? 0));
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}m`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}
