import { randomBytes, timingSafeEqual } from "node:crypto";
import type { SandboxProxyAuth } from "@muse/shared";

export const PROXY_AUTH_USERNAME = "muse";
export const PROXY_AUTHORIZATION_HEADER = "proxy-authorization";
export const LEGACY_RUN_ID_HEADER = "x-muse-run-id";

export type ProxyAuthCredentials = SandboxProxyAuth;

export interface ProxyTokenMeta {
  client?: "hook";
  policyDomain?: string;
  sourceKind?: "event_hook";
  sourceId?: string;
  sourceName?: string;
  threadId?: string;
}

export type ProxyAuthHeaders = Record<string, string | string[] | undefined>;

function constantTimeEquals(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  const length = Math.max(leftBytes.length, rightBytes.length, 1);
  const paddedLeft = Buffer.alloc(length);
  const paddedRight = Buffer.alloc(length);
  leftBytes.copy(paddedLeft);
  rightBytes.copy(paddedRight);
  const equal = timingSafeEqual(paddedLeft, paddedRight);
  return equal && leftBytes.length === rightBytes.length;
}

function readHeader(
  headers: ProxyAuthHeaders,
  name: string,
): string | undefined {
  const target = name.toLowerCase();
  let value: string | undefined;
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (Array.isArray(raw)) return raw.join(", ");
    if (typeof raw === "string") value = raw;
  }
  return value;
}

function decodeBase64Strict(encoded: string): string | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    return null;
  }
  try {
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.toString("base64") !== encoded) return null;
    return bytes.toString("utf8");
  } catch {
    return null;
  }
}

export function parseProxyAuthorizationHeader(
  value: string | undefined,
): ProxyAuthCredentials | null {
  if (!value) return null;
  const match = /^Basic\s+(\S+)$/i.exec(value.trim());
  if (!match?.[1]) return null;
  const decoded = decodeBase64Strict(match[1]);
  if (!decoded) return null;
  const separator = decoded.indexOf(":");
  if (separator <= 0) return null;
  const username = decoded.slice(0, separator);
  const password = decoded.slice(separator + 1);
  if (username !== PROXY_AUTH_USERNAME || password.length === 0) return null;
  return { username, password };
}

function safeIsRunActive(
  isRunActive: (runId: string) => boolean,
  runId: string,
): boolean {
  const key = runId.trim();
  if (!key) return false;
  try {
    return isRunActive(key);
  } catch {
    return false;
  }
}

function stringHeaders(headers: ProxyAuthHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(headers)) {
    if (typeof raw === "string") result[key] = raw;
    else if (Array.isArray(raw)) result[key] = raw.join(", ");
  }
  return result;
}

export interface ProxyRunResolutionInput {
  headers: ProxyAuthHeaders;
  host: string;
  method: string;
  preferredRunId?: string | null;
}

export interface ProxyRunResolutionOptions {
  auth: SentinelRunProxyAuth;
  isRunActive: (runId: string) => boolean;
  resolveActiveRunId?: (request: {
    headers: Record<string, string>;
    host: string;
    method: string;
  }) => string | null | undefined;
  /**
   * Opt-in compatibility escape hatch for legacy callers that still send the
   * internal `x-muse-run-id` header without per-Run proxy credentials. Defaults
   * to `false`: production proxy resolution must fail closed.
   */
  allowLegacyHeaderFallback?: boolean;
}

/**
 * Deep module owning per-Run proxy bearer credentials: minting
 * cryptographically random tokens, mapping token <-> Run, revoking them at Run
 * termination, and resolving `Proxy-Authorization` headers without exposing
 * token contents to callers or audit params.
 */
export class SentinelRunProxyAuth {
  private readonly tokenToRunId = new Map<string, string>();
  private readonly runIdToToken = new Map<string, string>();
  private readonly runIdToMeta = new Map<string, ProxyTokenMeta>();

  issue(runId: string, meta?: ProxyTokenMeta): ProxyAuthCredentials {
    const key = runId.trim();
    if (!key) {
      throw new Error("Run id is required for proxy authentication");
    }
    if (meta !== undefined) {
      this.runIdToMeta.set(key, { ...meta });
    }
    const existing = this.runIdToToken.get(key);
    if (existing) {
      return { username: PROXY_AUTH_USERNAME, password: existing };
    }
    const token = randomBytes(24).toString("base64url");
    this.runIdToToken.set(key, token);
    this.tokenToRunId.set(token, key);
    return { username: PROXY_AUTH_USERNAME, password: token };
  }

  getMeta(runId: string | null | undefined): ProxyTokenMeta | undefined {
    const key = runId?.trim();
    return key ? this.runIdToMeta.get(key) : undefined;
  }

  hasEphemeralSession(runId: string): boolean {
    const key = runId.trim();
    return (
      key.length > 0 && this.runIdToToken.has(key) && this.runIdToMeta.has(key)
    );
  }

  revoke(runId: string): boolean {
    const key = runId.trim();
    this.runIdToMeta.delete(key);
    const token = this.runIdToToken.get(key);
    if (!token) return false;
    this.runIdToToken.delete(key);
    this.tokenToRunId.delete(token);
    return true;
  }

  revokeAll(): void {
    this.runIdToToken.clear();
    this.tokenToRunId.clear();
    this.runIdToMeta.clear();
  }

  hasToken(runId: string): boolean {
    return this.runIdToToken.has(runId.trim());
  }

  private resolveToken(token: string): string | null {
    let matchedRunId: string | null = null;
    for (const [candidate, runId] of this.tokenToRunId) {
      if (constantTimeEquals(candidate, token)) matchedRunId = runId;
    }
    return matchedRunId;
  }

  resolveRunIdFromProxyAuth(
    headers: ProxyAuthHeaders,
    isRunActive: (runId: string) => boolean,
  ): string | null {
    const credentials = parseProxyAuthorizationHeader(
      readHeader(headers, PROXY_AUTHORIZATION_HEADER),
    );
    if (!credentials) return null;
    const runId = this.resolveToken(credentials.password);
    if (!runId) return null;
    return safeIsRunActive(isRunActive, runId) ? runId : null;
  }
}

export function resolveProxyRunId(
  input: ProxyRunResolutionInput,
  options: ProxyRunResolutionOptions,
): string | null {
  const hasProxyAuthHeader =
    readHeader(input.headers, PROXY_AUTHORIZATION_HEADER)?.trim().length ?? 0;
  const tokenRunId = options.auth.resolveRunIdFromProxyAuth(
    input.headers,
    options.isRunActive,
  );
  if (tokenRunId) return tokenRunId;

  // Only inherit the tunnel's preferredRunId when the client did not present
  // an explicit Proxy-Authorization header; forged or revoked credentials must
  // fall through directly to the fail-closed active-run resolver.
  if (hasProxyAuthHeader === 0 && input.preferredRunId) {
    const preferred = input.preferredRunId.trim();
    if (preferred && safeIsRunActive(options.isRunActive, preferred)) {
      return preferred;
    }
  }

  if (options.resolveActiveRunId) {
    try {
      const resolved = options
        .resolveActiveRunId({
          headers: stringHeaders(input.headers),
          host: input.host,
          method: input.method,
        })
        ?.trim();
      if (!resolved) return null;
      return safeIsRunActive(options.isRunActive, resolved) ? resolved : null;
    } catch {
      return null;
    }
  }

  if (options.allowLegacyHeaderFallback === true) {
    const headerValue = readHeader(input.headers, LEGACY_RUN_ID_HEADER)?.trim();
    if (!headerValue) return null;
    return safeIsRunActive(options.isRunActive, headerValue) ? headerValue : null;
  }

  // Fail closed: untrusted client headers never identify a Run unless legacy
  // compatibility was explicitly opted into.
  return null;
}
