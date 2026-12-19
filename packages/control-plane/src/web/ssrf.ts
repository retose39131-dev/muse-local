import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

function isPrivateIPv4(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(normalized)) return isPrivateIPv4(normalized);
  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return true;
    if (normalized.startsWith("ff")) return true;
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped?.[1]) return isPrivateIPv4(mapped[1]);
    return false;
  }
  return true;
}

function blockedHostMessage(host: string): string {
  return `SSRF_BLOCKED: Refusing to fetch private or loopback address "${host}"`;
}

/**
 * Rejects non-http(s) URLs and hosts that are loopback, link-local, private,
 * metadata or otherwise non-public. DNS resolution failures do not block the
 * request here because no connection to a private address can succeed without
 * resolving; if resolution returns a private address the fetch is refused.
 */
export async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError(`SSRF_BLOCKED: Invalid URL "${rawUrl}"`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfBlockedError(
      `SSRF_BLOCKED: Only http and https URLs are allowed (${parsed.protocol})`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError(
      "SSRF_BLOCKED: URLs with embedded credentials are not allowed",
    );
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) {
    throw new SsrfBlockedError(blockedHostMessage(host || "localhost"));
  }
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home") ||
    host.endsWith(".lan") ||
    host.endsWith(".intranet")
  ) {
    throw new SsrfBlockedError(blockedHostMessage(host));
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new SsrfBlockedError(blockedHostMessage(host));
    return parsed;
  }
  if (!host.includes(".")) {
    throw new SsrfBlockedError(blockedHostMessage(host));
  }
  try {
    const addresses = await Promise.race([
      dnsLookup(host, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("dns timeout")), 1_500);
        timer.unref?.();
      }),
    ]);
    for (const entry of addresses) {
      if (isPrivateAddress(entry.address)) {
        throw new SsrfBlockedError(blockedHostMessage(host));
      }
    }
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw error;
    // Unresolvable hostnames cannot reach a private address; let fetch fail.
  }
  return parsed;
}
