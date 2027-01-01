import {
  API_ACCESS_PROVIDER_KINDS,
  API_ACCESS_REQUEST_STATUSES,
  type ApiAccessProviderKind,
  type ApiAccessRequestDto,
  type ApiAccessRequestStatus,
} from "@muse/shared";
import { apiAccessRequests } from "../db/schema.js";
import { AppError } from "../errors.js";
import { normalizeHostPattern } from "../sentinel/host-match.js";

export const API_ACCESS_VAULT_SCOPE = "api_access";
export const API_ACCESS_PLACEHOLDER_VAULT_SCOPE = "api_access_placeholder";

const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

export type ApiAccessRow = typeof apiAccessRequests.$inferSelect;

export function isProviderKind(value: string): value is ApiAccessProviderKind {
  return (API_ACCESS_PROVIDER_KINDS as readonly string[]).includes(value);
}

export function isRequestStatus(value: string): value is ApiAccessRequestStatus {
  return (API_ACCESS_REQUEST_STATUSES as readonly string[]).includes(value);
}

export function parseJsonStringArray(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : null;
  } catch {
    return null;
  }
}

export function toApiAccessDto(row: ApiAccessRow): ApiAccessRequestDto {
  return {
    id: row.id,
    threadId: row.threadId,
    runId: row.runId,
    serviceName: row.serviceName,
    providerKind: isProviderKind(row.providerKind) ? row.providerKind : "bearer_token",
    allowedHosts: parseJsonStringArray(row.allowedHostsJson) ?? [],
    allowedMethods: parseJsonStringArray(row.allowedMethodsJson),
    headerName: row.headerName,
    headerPrefix: row.headerPrefix,
    vaultScope: row.vaultScope,
    vaultName: row.vaultName,
    description: row.description,
    docsUrl: row.docsUrl,
    status: isRequestStatus(row.status) ? row.status : "pending",
    standInTokenId: row.standInTokenId,
    tokenPrefix: row.tokenPrefix,
    rejectionReason: row.rejectionReason,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
    fulfilledAt: row.fulfilledAt !== null ? new Date(row.fulfilledAt).toISOString() : null,
  };
}

export function requireTrimmed(raw: string, maxLength: number, message: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new AppError(400, "VALIDATION_ERROR", message);
  }
  return trimmed;
}

export function normalizeHostListOrThrow(rawHosts: readonly string[]): string[] {
  if (!Array.isArray(rawHosts) || rawHosts.length === 0) {
    throw new AppError(400, "INVALID_API_ACCESS_HOST", "At least one allowed host is required");
  }
  const normalized: string[] = [];
  for (const raw of rawHosts) {
    let host: string;
    try {
      host = normalizeHostPattern(raw);
    } catch (error) {
      throw new AppError(
        400,
        "INVALID_API_ACCESS_HOST",
        error instanceof Error ? error.message : String(error),
      );
    }
    if (host.startsWith("*.") && !host.slice(2).includes(".")) {
      throw new AppError(
        400,
        "INVALID_API_ACCESS_HOST",
        `Wildcard host pattern "${raw}" is too broad; specify at least a second-level domain`,
      );
    }
    if (!normalized.includes(host)) normalized.push(host);
  }
  return normalized;
}

export function normalizeMethodsOrThrow(
  rawMethods: readonly string[] | null | undefined,
): string[] | null {
  if (!rawMethods || rawMethods.length === 0) return null;
  const methods: string[] = [];
  for (const raw of rawMethods) {
    const normalized = raw.trim().toUpperCase();
    if (!/^[A-Z]+$/.test(normalized)) {
      throw new AppError(400, "INVALID_API_ACCESS_METHOD", `Invalid HTTP method: ${raw}`);
    }
    if (!methods.includes(normalized)) methods.push(normalized);
  }
  return methods;
}

export function normalizeDocsUrlOrThrow(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, "INVALID_API_ACCESS_DOCS_URL", "docsUrl must use http:// or https://");
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
    throw new AppError(400, "INVALID_API_ACCESS_DOCS_URL", "docsUrl must use http:// or https://");
  }
  return parsed.toString();
}

export function normalizeHeaderNameOrThrow(raw: string | undefined): string {
  const trimmed = (raw ?? "Authorization").trim();
  if (!trimmed || trimmed.length > 80 || !HTTP_HEADER_NAME_RE.test(trimmed)) {
    throw new AppError(400, "VALIDATION_ERROR", "headerName must be a valid HTTP header name");
  }
  return trimmed;
}

export function resolveHeaderPrefix(
  rawPrefix: string | null | undefined,
  providerKind: ApiAccessProviderKind,
  headerName: string,
): string | null {
  if (rawPrefix !== undefined) {
    if (rawPrefix === null || rawPrefix.length === 0) return null;
    if (/[\r\n\0]/.test(rawPrefix) || rawPrefix.length > 40) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid headerPrefix");
    }
    return rawPrefix;
  }
  if (headerName.toLowerCase() === "authorization") {
    if (providerKind === "bearer_token" || providerKind === "oauth_token") return "Bearer ";
    if (providerKind === "basic_auth") return "Basic ";
  }
  return null;
}

export function validateApiAccessSecret(raw: unknown): string {
  if (
    typeof raw !== "string" ||
    raw.trim().length === 0 ||
    raw.length > 8_192 ||
    /[\r\n\0]/.test(raw)
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "API secret must be 1 to 8192 characters without CR, LF, or null bytes",
    );
  }
  return raw;
}

export function buildUsageHint(
  request: ApiAccessRequestDto,
  standInToken: string | null,
): string {
  if (request.status === "pending") {
    return `API access request for ${request.serviceName} is pending Owner fulfillment in Settings -> Credentials.`;
  }
  if (request.status === "rejected") {
    const suffix = request.rejectionReason ? ` Reason: ${request.rejectionReason}` : "";
    return `API access request for ${request.serviceName} was rejected by the Owner.${suffix}`;
  }
  if (request.status === "revoked") {
    return `API access for ${request.serviceName} has been revoked. Create a new request if access is needed again.`;
  }
  if (!standInToken) {
    return `Stand-in Token placeholder for ${request.serviceName} is unavailable. Ask the Owner to re-issue access.`;
  }
  const headerValue = `${request.headerPrefix ?? ""}${standInToken}`;
  const hosts = request.allowedHosts.join(", ");
  const methodsNote = request.allowedMethods?.length
    ? ` (allowed methods: ${request.allowedMethods.join(", ")})`
    : "";
  return `Pass header "${request.headerName}: ${headerValue}" on outbound requests to ${hosts}${methodsNote}. SentinelProxy will automatically substitute the Stand-in Token with the real Vault secret at the egress boundary.`;
}
