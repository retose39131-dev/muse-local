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

function ipv4FromMappedHex(hiHex: string, loHex: string): string | null {
  const hi = parseInt(hiHex, 16);
  const lo = parseInt(loHex, 16);
  if (
    !Number.isInteger(hi) ||
    !Number.isInteger(lo) ||
    hi < 0 ||
    hi > 0xffff ||
    lo < 0 ||
    lo > 0xffff
  ) {
    return null;
  }
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isPrivateAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(normalized)) return isPrivateIPv4(normalized);
  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    ) {
      return true;
    }
    if (normalized.startsWith("ff")) return true;
    const mappedDotted = normalized.match(
      /^(?:0+:){0,5}(?::|0:)?ffff:(\d+\.\d+\.\d+\.\d+)$/,
    );
    if (mappedDotted?.[1]) return isPrivateIPv4(mappedDotted[1]);
    const mappedHex = normalized.match(
      /^(?:(?:0+:){0,5}(?::|0:)?ffff|64:ff9b::):?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/,
    );
    if (mappedHex?.[1] && mappedHex?.[2]) {
      const ipv4 = ipv4FromMappedHex(mappedHex[1], mappedHex[2]);
      return ipv4 ? isPrivateIPv4(ipv4) : true;
    }
    if (normalized.includes(":ffff:") || normalized.startsWith("64:ff9b:")) {
      return true;
    }
    return false;
  }
  return true;
}

function blockedHostMessage(host: string): string {
  return `SSRF_BLOCKED: Refusing to fetch private or loopback address "${host}"`;
}

/**
 * Synchronous URL-syntax and literal-host SSRF guard. Rejects non-http(s) URLs,
 * embedded credentials, localhost/internal suffixes, and private IPv4/IPv6
 * literals (including hex-normalized IPv4-mapped IPv6 such as `::ffff:7f00:1`).
 */
export function assertPublicHttpUrlSyntax(rawUrl: string): URL {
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
  return parsed;
}

/**
 * Rejects non-http(s) URLs and hosts that are loopback, link-local, private,
 * metadata or otherwise non-public. DNS resolution failures do not block the
 * request here because no connection to a private address can succeed without
 * resolving; if resolution returns a private address the fetch is refused.
 */
export async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = assertPublicHttpUrlSyntax(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return parsed;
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
