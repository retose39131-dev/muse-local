import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  MODEL_PROVIDERS,
  CUSTOM_PROVIDER_PROTOCOLS,
  type CustomProviderCreateRequest,
  type CustomProviderProtocol,
  type CustomProviderUpdateRequest,
  type ModelProviderId,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { customProviders, providerModels } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";

export const PROVIDER_SECRET_SCOPE = "model_provider";
export const PROVIDER_HEADERS_SCOPE = "model_provider_headers";

export type CustomProviderRow = typeof customProviders.$inferSelect;

export interface CustomProviderStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
}

export function isBuiltinProvider(value: string): value is ModelProviderId {
  return (MODEL_PROVIDERS as readonly string[]).includes(value);
}

export function isCustomProtocol(
  value: string,
): value is CustomProviderProtocol {
  return (CUSTOM_PROVIDER_PROTOCOLS as readonly string[]).includes(value);
}

export function normalizeProviderHeaders(
  headers: Record<string, string> | null | undefined,
): Record<string, string> {
  const normalized: Record<string, string> = {};
  if (!headers) return normalized;
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = rawName.trim();
    const value = rawValue.trim();
    if (!name) continue;
    normalized[name] = value;
  }
  return normalized;
}

export function parseProviderHeaderNames(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Ignore malformed persisted header metadata.
  }
  return [];
}

export function parseProviderHeadersSecret(
  raw: string | null,
): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(parsed)) {
        if (typeof value === "string") headers[name] = value;
      }
      return headers;
    }
  } catch {
    // Ignore malformed vault payload.
  }
  return {};
}

export function dedupeModelIds(models: readonly string[]): string[] {
  const result: string[] = [];
  for (const model of models) {
    if (!result.includes(model)) result.push(model);
  }
  return result;
}

export class CustomProviderStore {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(options: CustomProviderStoreOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getRow(provider: string): CustomProviderRow | undefined {
    return this.db
      .select()
      .from(customProviders)
      .where(eq(customProviders.id, provider))
      .get();
  }

  isCustomProvider(provider: string): boolean {
    return this.getRow(provider) !== undefined;
  }

  listRows(): CustomProviderRow[] {
    return this.db
      .select()
      .from(customProviders)
      .orderBy(asc(customProviders.createdAt), asc(customProviders.id))
      .all();
  }

  savedModels(provider: string): string[] {
    return this.db
      .select({ model: providerModels.model })
      .from(providerModels)
      .where(eq(providerModels.provider, provider))
      .orderBy(asc(providerModels.id))
      .all()
      .map((row) => row.model);
  }

  dedupeModels(models: readonly string[]): string[] {
    return dedupeModelIds(models);
  }

  private storeHeadersSecret(
    provider: string,
    headers: Record<string, string>,
  ): void {
    if (Object.keys(headers).length > 0) {
      this.vault.putSecret(
        PROVIDER_HEADERS_SCOPE,
        provider,
        JSON.stringify(headers),
      );
    } else {
      this.vault.deleteSecret(PROVIDER_HEADERS_SCOPE, provider);
    }
  }

  getHeadersSecret(provider: string): Record<string, string> {
    return parseProviderHeadersSecret(
      this.vault.getSecret(PROVIDER_HEADERS_SCOPE, provider),
    );
  }

  create(request: CustomProviderCreateRequest): CustomProviderRow {
    const now = this.nowMs();
    let id = "";
    for (;;) {
      id = `custom_${randomBytes(8).toString("hex")}`;
      if (!isBuiltinProvider(id) && !this.isCustomProvider(id)) break;
    }
    const headers = normalizeProviderHeaders(request.headers);
    const headerNames = Object.keys(headers);
    this.vault.putSecret(PROVIDER_SECRET_SCOPE, id, request.apiKey.trim());
    this.storeHeadersSecret(id, headers);
    const row: CustomProviderRow = {
      id,
      name: request.name.trim(),
      protocol: request.protocol,
      baseUrl: request.baseUrl.trim().replace(/\/+$/, ""),
      headerNames: JSON.stringify(headerNames),
      keyLast4: request.apiKey.trim().slice(-4),
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(customProviders).values(row).run();
    return row;
  }

  update(
    provider: string,
    request: CustomProviderUpdateRequest,
  ): CustomProviderRow {
    const row = this.getRow(provider);
    if (!row) {
      throw new AppError(
        404,
        "PROVIDER_NOT_FOUND",
        `Custom provider "${provider}" was not found`,
      );
    }
    const now = this.nowMs();
    const name = request.name !== undefined ? request.name.trim() : row.name;
    const protocol = request.protocol ?? row.protocol;
    const baseUrl =
      request.baseUrl !== undefined
        ? request.baseUrl.trim().replace(/\/+$/, "")
        : row.baseUrl;
    let keyLast4 = row.keyLast4;
    if (request.apiKey !== undefined) {
      const apiKey = request.apiKey.trim();
      this.vault.putSecret(PROVIDER_SECRET_SCOPE, provider, apiKey);
      keyLast4 = apiKey.slice(-4);
    }
    let headerNamesRaw = row.headerNames;
    if (request.headers !== undefined) {
      const headers = normalizeProviderHeaders(request.headers);
      headerNamesRaw = JSON.stringify(Object.keys(headers));
      this.storeHeadersSecret(provider, headers);
    }
    this.db
      .update(customProviders)
      .set({
        name,
        protocol,
        baseUrl,
        headerNames: headerNamesRaw,
        keyLast4,
        updatedAt: now,
      })
      .where(eq(customProviders.id, provider))
      .run();
    return {
      ...row,
      name,
      protocol,
      baseUrl,
      headerNames: headerNamesRaw,
      keyLast4,
      updatedAt: now,
    };
  }

  delete(provider: string): CustomProviderRow {
    const row = this.getRow(provider);
    if (!row) {
      throw new AppError(
        404,
        "PROVIDER_NOT_FOUND",
        `Custom provider "${provider}" was not found`,
      );
    }
    this.vault.deleteSecret(PROVIDER_SECRET_SCOPE, provider);
    this.vault.deleteSecret(PROVIDER_HEADERS_SCOPE, provider);
    this.db
      .delete(providerModels)
      .where(eq(providerModels.provider, provider))
      .run();
    this.db
      .delete(customProviders)
      .where(eq(customProviders.id, provider))
      .run();
    return row;
  }

  addModel(provider: string, model: string, now: number): void {
    this.db
      .insert(providerModels)
      .values({ provider, model, createdAt: now })
      .onConflictDoNothing()
      .run();
  }

  removeModel(provider: string, model: string): void {
    this.db
      .delete(providerModels)
      .where(
        and(
          eq(providerModels.provider, provider),
          eq(providerModels.model, model),
        ),
      )
      .run();
  }
}
