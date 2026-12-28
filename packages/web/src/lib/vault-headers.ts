import { translateError, type Translate } from "./i18n";

/** Parse JSON object or `Name: Value` lines into a header map for Vault storage. */
export function parseVaultHeadersInput(
  raw: string,
  t: Translate = translateError,
): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        throw new Error(t("Each header line must use Name: Value format"));
      }
      if (typeof value !== "string") {
        throw new Error(t("Header {key} must be a string", { key }));
      }
      result[trimmedKey] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const rawLine of trimmed.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator === -1) {
      throw new Error(t("Each header line must use Name: Value format"));
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!key) {
      throw new Error(t("Each header line must use Name: Value format"));
    }
    result[key] = value;
  }
  return result;
}
