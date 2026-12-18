import net from "node:net";

function normalizeHostRaw(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
}

function isValidHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (hostname.length > 253) return false;
  const labels = hostname.split(".");
  return labels.every(
    (label) =>
      label.length > 0 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

/** Normalizes and validates a host or `*.example.com` wildcard pattern. */
export function normalizeHostPattern(raw: string): string {
  const normalized = normalizeHostRaw(raw);
  if (!normalized) {
    throw new Error("Host pattern must not be empty");
  }
  if (normalized.includes("://") || normalized.includes("/")) {
    throw new Error(`Host pattern must not include a scheme or path: ${raw}`);
  }
  if (normalized.startsWith("*.")) {
    const base = normalized.slice(2);
    if (!isValidHostname(base)) {
      throw new Error(`Invalid wildcard host pattern: ${raw}`);
    }
    return `*.${base}`;
  }
  if (normalized.includes("*")) {
    throw new Error(`Invalid wildcard host pattern: ${raw}`);
  }
  if (net.isIP(normalized) !== 0 || isValidHostname(normalized)) {
    return normalized;
  }
  throw new Error(`Invalid host pattern: ${raw}`);
}

export function normalizeHost(raw: string): string {
  return normalizeHostRaw(raw);
}

export function hostMatchesPattern(host: string, pattern: string): boolean {
  const normalizedHost = normalizeHostRaw(host);
  const normalizedPattern = normalizeHostRaw(pattern);
  if (!normalizedHost || !normalizedPattern) return false;
  if (normalizedPattern.startsWith("*.")) {
    const suffix = normalizedPattern.slice(1);
    return (
      normalizedHost.endsWith(suffix) &&
      normalizedHost.length > suffix.length
    );
  }
  return normalizedHost === normalizedPattern;
}

export function hostMatchesAny(host: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => hostMatchesPattern(host, pattern));
}
