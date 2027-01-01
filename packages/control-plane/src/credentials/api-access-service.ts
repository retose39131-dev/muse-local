import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import type {
  ApiAccessCheckResponse,
  ApiAccessFulfillRequest,
  ApiAccessFulfillResponse,
  ApiAccessRequestCreateInput,
  ApiAccessRequestDto,
  ApiAccessRequestStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { apiAccessRequests, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { StandInTokenService } from "../sentinel/standin-service.js";
import type { Vault } from "../vault/vault.js";
import {
  API_ACCESS_PLACEHOLDER_VAULT_SCOPE,
  API_ACCESS_VAULT_SCOPE,
  buildUsageHint,
  isProviderKind,
  isRequestStatus,
  normalizeDocsUrlOrThrow,
  normalizeHeaderNameOrThrow,
  normalizeHostListOrThrow,
  normalizeMethodsOrThrow,
  parseJsonStringArray,
  requireTrimmed,
  resolveHeaderPrefix,
  toApiAccessDto,
  validateApiAccessSecret,
  type ApiAccessRow,
} from "./api-access-helpers.js";
import {
  bindApiAccessVaultSecrets,
  cleanupApiAccessRowSecrets,
  readApiAccessStandInPlaceholder,
} from "./api-access-secrets.js";

export { API_ACCESS_VAULT_SCOPE, API_ACCESS_PLACEHOLDER_VAULT_SCOPE };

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
    cleanupApiAccessRowSecrets({ vault: this.vault, standInTokens: this.standInTokens }, row, deleteStandInToken);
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
    return this.broadcastUpdated(toApiAccessDto(row));
  }

  list(filter?: { status?: ApiAccessRequestStatus }): ApiAccessRequestDto[] {
    if (filter?.status !== undefined && !isRequestStatus(filter.status)) {
      throw new AppError(400, "VALIDATION_ERROR", `Invalid API access request status: ${String(filter.status)}`);
    }
    const base = this.db.select().from(apiAccessRequests);
    const rows = (filter?.status ? base.where(eq(apiAccessRequests.status, filter.status)) : base)
      .orderBy(desc(apiAccessRequests.updatedAt), desc(apiAccessRequests.createdAt), asc(apiAccessRequests.id))
      .all();
    return rows.map(toApiAccessDto);
  }

  get(id: string): ApiAccessRequestDto {
    return toApiAccessDto(this.requireRow(id));
  }

  fulfill(id: string, input: ApiAccessFulfillRequest): ApiAccessFulfillResponse {
    const row = this.requireRow(id);
    if (row.status !== "pending") {
      throw new AppError(409, "API_ACCESS_REQUEST_NOT_PENDING", `API access request ${id} is ${row.status} and cannot be fulfilled`);
    }
    const secret = validateApiAccessSecret(input.secret);
    const allowedHosts =
      input.allowedHosts !== undefined
        ? normalizeHostListOrThrow(input.allowedHosts)
        : normalizeHostListOrThrow(parseJsonStringArray(row.allowedHostsJson) ?? []);
    const allowedMethods =
      input.allowedMethods !== undefined
        ? normalizeMethodsOrThrow(input.allowedMethods)
        : parseJsonStringArray(row.allowedMethodsJson);
    const created = bindApiAccessVaultSecrets(
      { vault: this.vault, standInTokens: this.standInTokens },
      { row, secret, allowedHosts, allowedMethods },
      (bound) => {
        const now = this.nowMs();
        this.db
          .update(apiAccessRequests)
          .set({
            allowedHostsJson: JSON.stringify(allowedHosts),
            allowedMethodsJson: allowedMethods ? JSON.stringify(allowedMethods) : null,
            status: "fulfilled",
            standInTokenId: bound.id,
            tokenPrefix: bound.tokenPrefix,
            rejectionReason: null,
            fulfilledAt: now,
            updatedAt: now,
          })
          .where(eq(apiAccessRequests.id, row.id))
          .run();
      },
    );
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
    let request = toApiAccessDto(row);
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
    const standInToken =
      request.status === "fulfilled"
        ? readApiAccessStandInPlaceholder({ vault: this.vault }, request.id)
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
