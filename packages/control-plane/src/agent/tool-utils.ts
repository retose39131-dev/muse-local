/** Shared helpers for presenting Built-in Tool step labels and errors. */

export function pickString(
  params: Record<string, unknown>,
  keys: readonly string[],
): string {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return "";
}

export function summaryFromResult(result: unknown, fallback: string): string {
  if (result && typeof result === "object" && !Array.isArray(result)) {
    const summary = (result as Record<string, unknown>).summary;
    if (typeof summary === "string" && summary.trim().length > 0) {
      return summary.trim();
    }
  }
  return fallback;
}

export function toolErrorMessage(
  error: unknown,
  options: { includeCode?: boolean } = {},
): string {
  if (!(error instanceof Error)) return String(error);
  if (!options.includeCode) return error.message;
  const code =
    "code" in error && typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : null;
  return code ? `${code}: ${error.message}` : error.message;
}
