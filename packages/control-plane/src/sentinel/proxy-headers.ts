import type {
  IncomingHttpHeaders,
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import net from "node:net";
import type { Socket } from "node:net";
import { normalizeHost } from "./host-match.js";
import { PROXY_AUTHORIZATION_HEADER } from "./proxy-run-auth.js";

export {
  buildAuditParams,
  sanitizeBodyForAudit,
  sanitizeHeadersForAudit,
  sanitizeUrlForAudit,
} from "./proxy-audit-sanitize.js";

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

export class BodyTooLargeError extends Error {
  constructor(limit: number) {
    super(`Request body exceeds Sentinel limit of ${limit} bytes`);
    this.name = "BodyTooLargeError";
  }
}

export function isPayloadTooLarge(error: unknown): boolean {
  return error instanceof BodyTooLargeError;
}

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

export function formatHostForUrl(host: string): string {
  const normalized = normalizeHost(host);
  return net.isIP(normalized) === 6 ? `[${normalized}]` : normalized;
}

export function parseAuthority(authority: string | undefined): {
  host: string;
  port: number;
} | null {
  const raw = authority?.trim() ?? "";
  if (!raw) return null;
  let host: string;
  let portText: string | undefined;
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    if (end === -1) return null;
    host = raw.slice(1, end);
    const rest = raw.slice(end + 1);
    if (rest.startsWith(":")) portText = rest.slice(1);
    else if (rest.length > 0) return null;
  } else {
    const separator = raw.lastIndexOf(":");
    if (separator === -1) {
      host = raw;
    } else {
      host = raw.slice(0, separator);
      portText = raw.slice(separator + 1);
    }
  }
  const port =
    portText === undefined || portText === "" ? 443 : Number(portText);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return { host: normalizeHost(host), port };
}

export function readRequestBody(
  req: IncomingMessage,
  limit: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
    };
    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > limit) {
        settled = true;
        cleanup();
        chunks.length = 0;
        if (typeof req.resume === "function") req.resume();
        reject(new BodyTooLargeError(limit));
        return;
      }
      chunks.push(buf);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks));
    };
    const onError = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      chunks.length = 0;
      reject(error);
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

export function sendJsonResponse(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.setHeader("content-length", String(Buffer.byteLength(payload)));
  res.end(payload);
}

export function sendRawSocketResponse(
  socket: Socket,
  status: number,
  statusText: string,
  body: unknown,
): void {
  if (socket.destroyed) return;
  const payload = JSON.stringify(body);
  const response =
    `HTTP/1.1 ${status} ${statusText}\r\n` +
    "Content-Type: application/json; charset=utf-8\r\n" +
    "Cache-Control: no-store\r\n" +
    `Content-Length: ${Buffer.byteLength(payload)}\r\n` +
    "Connection: close\r\n\r\n" +
    payload;
  socket.end(response);
}
