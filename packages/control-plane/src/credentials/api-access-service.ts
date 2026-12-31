import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import {
  API_ACCESS_PROVIDER_KINDS,
  API_ACCESS_REQUEST_STATUSES,
  type ApiAccessCheckResponse,
  type ApiAccessFulfillRequest,
  type ApiAccessFulfillResponse,
  type ApiAccessProviderKind,
  type ApiAccessRequestCreateInput,
  type ApiAccessRequestDto,
  type ApiAccessRequestStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { apiAccessRequests, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { normalizeHostPattern } from "../sentinel/host-match.js";
import type { StandInTokenService } from "../sentinel/standin-service.js";
import type { Vault } from "../vault/vault.js";

export const API_ACCESS_VAULT_SCOPE = "api_access";
export const API_ACCESS_PLACEHOLDER_VAULT_SCOPE = "api_access_placeholder";

const HTTP_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

type ApiAccessRow = typeof apiAccessRequests.$inferSelect;

export interface ApiAccessServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  standInTokens: StandInTokenService;
  realtime?: Pick<RealtimeHub, "broadcast">;
  clock?: () => Date;
}

export type CreateApiAccessRequestInput = ApiAccessRequestCreateInput & {
  threadId?: string | null;
  runId?: string | null;
};

function isProviderKind(value: string): value is ApiAccessProviderKind {
  return (API_ACCESS_PROVIDER_KINDS as readonly string[]).includes(value);
}

function isRequestStatus(value: string): value is ApiAccessRequestStatus {
  return (API_ACCESS_REQUEST_STATUSES as readonly string[]).includes(value);
}

function parseJsonStringArray(raw: string | null): string[] | null {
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

function toDto(row: ApiAccessRow): ApiAccessRequestDto {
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

function requireTrimmed(raw: string, maxLength: number, message: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new AppError(400, "VALIDATION_ERROR", message);
  }
  return trimmed;
}

function normalizeHostListOrThrow(rawHosts: readonly string[]): string[] {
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

function normalizeMethodsOrThrow(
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

function normalizeDocsUrlOrThrow(raw: string | null | undefined): string | null {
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

function normalizeHeaderNameOrThrow(raw: string | undefined): string {
  const trimmed = (raw ?? "Authorization").trim();
  if (!trimmed || trimmed.length > 80 || !HTTP_HEADER_NAME_RE.test(trimmed)) {
    throw new AppError(400, "VALIDATION_ERROR", "headerName must be a valid HTTP header name");
  }
  return trimmed;
}

function resolveHeaderPrefix(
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

function buildUsageHint(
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

export class ApiAccessService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly standInTokens: StandInTokenService;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;
  private readonly clock: () => Date;

  constructor(options: ApiAccessServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.standInTokens = options.standInTokens;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private requireRow(id: string): ApiAccessRow {
    const row = this.db
      .select()
      .from(apiAccessRequests)
      .where(eq(apiAccessRequests.id, id))
      .get();
    if (!row) {
      throw new AppError(404, "API_ACCESS_REQUEST_NOT_FOUND", `API access request ${id} was not found`);
    }
    return row;
  }

  private resolveExistingThreadId(rawThreadId: string | null | undefined): string | null {
    const trimmed = rawThreadId?.trim();
    if (!trimmed) return null;
    const found = this.db.select({ id: threads.id }).from(threads).where(eq(threads.id, trimmed)).get();
    return found ? found.id : null;
  }

  private broadcastUpdated(request: ApiAccessRequestDto): ApiAccessRequestDto {
    this.realtime?.broadcast({ type: "api_access_request.updated", request });
    return request;
  }

  private cleanupRowSecrets(row: ApiAccessRow, deleteStandInToken = true): void {
    this.vault.deleteSecret(row.vaultScope, row.vaultName);
    this.vault.deleteSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id);
    if (deleteStandInToken && row.standInTokenId) {
      try {
        this.standInTokens.delete(row.standInTokenId);
      } catch (error) {
        if (!(error instanceof AppError && error.code === "STANDIN_TOKEN_NOT_FOUND")) {
          throw error;
        }
      }
    }
  }

  createRequest(input: CreateApiAccessRequestInput): ApiAccessRequestDto {
    const serviceName = requireTrimmed(input.serviceName, 120, "serviceName is required");
    const providerKind = input.providerKind ?? "bearer_token";
    if (!isProviderKind(providerKind)) {
      throw new AppError(400, "VALIDATION_ERROR", `Unsupported providerKind: ${String(providerKind)}`);
    }
    const allowedHosts = normalizeHostListOrThrow(input.allowedHosts);
    const allowedMethods = normalizeMethodsOrThrow(input.allowedMethods);
    const headerName = normalizeHeaderNameOrThrow(input.headerName);
    const headerPrefix = resolveHeaderPrefix(input.headerPrefix, providerKind, headerName);
    const description = requireTrimmed(input.description, 2_000, "description is required");
    const docsUrl = normalizeDocsUrlOrThrow(input.docsUrl);
    const id = `api_req_${randomUUID()}`;
    const now = this.nowMs();
    const row: ApiAccessRow = {
      id,
      threadId: this.resolveExistingThreadId(input.threadId),
      runId: input.runId?.trim() || null,
      serviceName,
      providerKind,
      allowedHostsJson: JSON.stringify(allowedHosts),
      allowedMethodsJson: allowedMethods ? JSON.stringify(allowedMethods) : null,
      headerName,
      headerPrefix,
      vaultScope: API_ACCESS_VAULT_SCOPE,
      vaultName: `api_access_${id}`,
      description,
      docsUrl,
      status: "pending",
      standInTokenId: null,
      tokenPrefix: null,
      rejectionReason: null,
      createdAt: now,
      updatedAt: now,
      fulfilledAt: null,
    };
    this.db.insert(apiAccessRequests).values(row).run();
    return this.broadcastUpdated(toDto(row));
  }

  list(filter?: { status?: ApiAccessRequestStatus }): ApiAccessRequestDto[] {
    if (filter?.status !== undefined && !isRequestStatus(filter.status)) {
      throw new AppError(400, "VALIDATION_ERROR", `Invalid API access request status: ${String(filter.status)}`);
    }
    const base = this.db.select().from(apiAccessRequests);
    const rows = (filter?.status ? base.where(eq(apiAccessRequests.status, filter.status)) : base)
      .orderBy(desc(apiAccessRequests.updatedAt), desc(apiAccessRequests.createdAt), asc(apiAccessRequests.id))
      .all();
    return rows.map(toDto);
  }

  get(id: string): ApiAccessRequestDto {
    return toDto(this.requireRow(id));
  }

  fulfill(id: string, input: ApiAccessFulfillRequest): ApiAccessFulfillResponse {
    const row = this.requireRow(id);
    if (row.status !== "pending") {
      throw new AppError(409, "API_ACCESS_REQUEST_NOT_PENDING", `API access request ${id} is ${row.status} and cannot be fulfilled`);
    }
    if (
      typeof input.secret !== "string" ||
      input.secret.trim().length === 0 ||
      input.secret.length > 8_192 ||
      /[\r\n\0]/.test(input.secret)
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "API secret must be 1 to 8192 characters without CR, LF, or null bytes",
      );
    }

    const allowedHosts =
      input.allowedHosts !== undefined
        ? normalizeHostListOrThrow(input.allowedHosts)
        : normalizeHostListOrThrow(parseJsonStringArray(row.allowedHostsJson) ?? []);
    const allowedMethods =
      input.allowedMethods !== undefined
        ? normalizeMethodsOrThrow(input.allowedMethods)
        : parseJsonStringArray(row.allowedMethodsJson);

    this.vault.putSecret(row.vaultScope, row.vaultName, input.secret);
    let created: ReturnType<StandInTokenService["create"]>;
    try {
      created = this.standInTokens.create({
        label: row.serviceName,
        vaultScope: row.vaultScope,
        vaultName: row.vaultName,
        allowedHosts,
        ...(allowedMethods ? { allowedMethods } : {}),
      });
    } catch (error) {
      this.vault.deleteSecret(row.vaultScope, row.vaultName);
      throw error;
    }

    try {
      this.vault.putSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id, created.token);
      const now = this.nowMs();
      this.db
        .update(apiAccessRequests)
        .set({
          allowedHostsJson: JSON.stringify(allowedHosts),
          allowedMethodsJson: allowedMethods ? JSON.stringify(allowedMethods) : null,
          status: "fulfilled",
          standInTokenId: created.id,
          tokenPrefix: created.tokenPrefix,
          rejectionReason: null,
          fulfilledAt: now,
          updatedAt: now,
        })
        .where(eq(apiAccessRequests.id, row.id))
        .run();
    } catch (error) {
      this.vault.deleteSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id);
      this.vault.deleteSecret(row.vaultScope, row.vaultName);
      try {
        this.standInTokens.delete(created.id);
      } catch {
        // Best-effort rollback cleanup.
      }
      throw error;
    }

    const request = this.broadcastUpdated(this.get(row.id));
    return { request, tokenPrefix: created.tokenPrefix, standInTokenId: created.id };
  }

  reject(id: string, reason?: string): ApiAccessRequestDto {
    const row = this.requireRow(id);
    if (row.status !== "pending") {
      throw new AppError(409, "API_ACCESS_REQUEST_NOT_PENDING", `API access request ${id} is ${row.status} and cannot be rejected`);
    }
    this.db
      .update(apiAccessRequests)
      .set({ status: "rejected", rejectionReason: reason?.trim() || null, updatedAt: this.nowMs() })
      .where(eq(apiAccessRequests.id, row.id))
      .run();
    return this.broadcastUpdated(this.get(row.id));
  }

  revoke(id: string): ApiAccessRequestDto {
    const row = this.requireRow(id);
    this.cleanupRowSecrets(row);
    this.db
      .update(apiAccessRequests)
      .set({ status: "revoked", standInTokenId: null, updatedAt: this.nowMs() })
      .where(eq(apiAccessRequests.id, row.id))
      .run();
    return this.broadcastUpdated(this.get(row.id));
  }

  checkAccess(id: string): ApiAccessCheckResponse {
    const row = this.requireRow(id);
    let request = toDto(row);
    if (request.status === "fulfilled") {
      const tokenActive = Boolean(
        request.standInTokenId && this.standInTokens.get(request.standInTokenId),
      );
      if (!tokenActive) {
        this.cleanupRowSecrets(row, false);
        this.db
          .update(apiAccessRequests)
          .set({ status: "revoked", standInTokenId: null, updatedAt: this.nowMs() })
          .where(eq(apiAccessRequests.id, row.id))
          .run();
        request = this.broadcastUpdated(this.get(row.id));
        return {
          request,
          ready: false,
          standInToken: null,
          usageHint: buildUsageHint(request, null),
        };
      }
    }
    // Security boundary: ONLY read the proxy stand-in placeholder, NEVER the real Vault secret.
    const standInToken =
      request.status === "fulfilled"
        ? this.vault.getSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, request.id)
        : null;
    const ready = request.status === "fulfilled" && Boolean(standInToken);
    return { request, ready, standInToken, usageHint: buildUsageHint(request, standInToken) };
  }

  /** Removes all API access Vault secrets, Stand-in Tokens, and DB rows without broadcasting stale revoked events. */
  resetAllQuietly(): void {
    const rows = this.db.select().from(apiAccessRequests).all();
    for (const row of rows) {
      this.cleanupRowSecrets(row);
    }
    this.db.delete(apiAccessRequests).run();
  }
}
