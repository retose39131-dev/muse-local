import type { IncomingHttpHeaders, OutgoingHttpHeaders } from "node:http";
import { PROXY_AUTHORIZATION_HEADER } from "./proxy-run-auth.js";

export {
  buildAuditParams,
  sanitizeBodyForAudit,
  sanitizeHeadersForAudit,
  sanitizeUrlForAudit,
} from "./proxy-audit-sanitize.js";

export {
  BodyTooLargeError,
  formatHostForUrl,
  isPayloadTooLarge,
  parseAuthority,
  readRequestBody,
  sendJsonResponse,
  sendRawSocketResponse,
} from "./proxy-http-wire.js";

export type HeaderMap = Record<string, string>;

export const RUN_ID_HEADER = "x-muse-run-id";

export const DEFAULT_MAX_BODY_BYTES = 1_048_576;

export const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export function stripControlHeaders(headers: HeaderMap): HeaderMap {
  const next = { ...headers };
  delete next[RUN_ID_HEADER];
  delete next[PROXY_AUTHORIZATION_HEADER];
  return next;
}

export function toHeaderMapIncoming(headers: IncomingHttpHeaders): HeaderMap {
  const result: HeaderMap = {};
  for (const [key, raw] of Object.entries(headers)) {
    if (raw === undefined) continue;
    const value = Array.isArray(raw) ? raw.join(", ") : raw;
    result[key.toLowerCase()] = value;
  }
  return result;
}

export function toHeaderMapRecord(headers: Record<string, unknown>): HeaderMap {
  const result: HeaderMap = {};
  for (const [key, raw] of Object.entries(headers)) {
    if (typeof raw === "string") {
      result[key.toLowerCase()] = raw;
    }
  }
  return result;
}

export function extractHeaderValue(
  headers: HeaderMap,
  name: string,
): string | undefined {
  return headers[name.toLowerCase()];
}

export function isBrowserRequest(headers: HeaderMap): boolean {
  const userAgent = extractHeaderValue(headers, "user-agent") ?? "";
  const looksLikeBrowser =
    /mozilla\/5\.0|applewebkit|chrome\/|chromium\/|firefox\/|safari\/|edg\//i.test(
      userAgent,
    );
  const hasFetchMetadata = [
    "sec-fetch-mode",
    "sec-fetch-site",
    "sec-fetch-dest",
    "sec-ch-ua",
    "sec-ch-ua-platform",
  ].some((name) => headers[name] !== undefined);
  return looksLikeBrowser || hasFetchMetadata;
}

export function detectClient(headers: HeaderMap): "browser" | "script" {
  return isBrowserRequest(headers) ? "browser" : "script";
}

export function normalizeOutgoingHeaders(
  headers: HeaderMap,
  method: string,
  bodyLength: number,
  targetUrl: URL,
): OutgoingHttpHeaders {
  const connectionTokens = (headers.connection ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const outgoing: OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || connectionTokens.includes(lower)) {
      continue;
    }
    if (lower === "host" || lower === "content-length") continue;
    outgoing[lower] = value;
  }
  outgoing.host = targetUrl.host;
  if (
    bodyLength > 0 ||
    headers["content-length"] !== undefined ||
    method === "POST" ||
    method === "PUT" ||
    method === "PATCH"
  ) {
    outgoing["content-length"] = String(bodyLength);
  }
  return outgoing;
}

export function filterResponseHeaders(
  headers: IncomingHttpHeaders,
): OutgoingHttpHeaders {
  const connectionTokens = (headers.connection ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const result: OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || connectionTokens.includes(lower)) {
      continue;
    }
    result[lower] = value;
  }
  return result;
}
