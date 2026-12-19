import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  MODEL_ROLES,
  type CustomProviderCreateRequest,
  type CustomProviderProtocol,
  type CustomProviderUpdateRequest,
  type ModelProviderId,
  type ModelRole,
  type ModelRouteStatus,
  type ModelSettingsResponse,
  type ProviderKind,
  type ProviderModelsFetchResponse,
  type ProviderProtocol,
  type ProviderStatus,
  type ProviderTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  customProviders,
  modelRoutes,
  providerModels,
  providerSettings,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  DEFAULT_PROVIDER_BASE_URLS,
  fetchProviderModels,
  probeProviderConnectivity,
  type ProviderEndpointConfig,
} from "./remote-models.js";

export const PROVIDER_SECRET_SCOPE = "model_provider";
export const PROVIDER_HEADERS_SCOPE = "model_provider_headers";

type CustomProviderRow = typeof customProviders.$inferSelect;

function isBuiltinProvider(value: string): value is ModelProviderId {
  return (MODEL_PROVIDERS as readonly string[]).includes(value);
}

function isCustomProtocol(value: string): value is CustomProviderProtocol {
  return (CUSTOM_PROVIDER_PROTOCOLS as readonly string[]).includes(value);
}

function isModelRole(value: string): value is ModelRole {
  return (MODEL_ROLES as readonly string[]).includes(value);
}

function maskKey(last4: string): string {
  return `••••••••${last4}`;
}

function normalizeHeaders(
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

function parseHeaderNames(raw: string): string[] {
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

function parseHeadersSecret(raw: string | null): Record<string, string> {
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

export interface ResolvedModelRoute {
  role: ModelRole;
  provider: string;
  model: string;
}

export interface ProviderRuntimeConfig {
  id: string;
  kind: ProviderKind;
  protocol: ProviderProtocol;
  baseUrl: string | null;
  headers: Record<string, string>;
  apiKey: string;
}

export class ModelSettingsService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(db: MuseDatabase, vault: Vault, options: { clock?: () => Date } = {}) {
    this.db = db;
    this.vault = vault;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getCustomProviderRow(provider: string): CustomProviderRow | undefined {
    return this.db
      .select()
      .from(customProviders)
      .where(eq(customProviders.id, provider))
      .get();
  }

  isBuiltinProvider(provider: string): provider is ModelProviderId {
    return isBuiltinProvider(provider);
  }

  isCustomProvider(provider: string): boolean {
    return this.getCustomProviderRow(provider) !== undefined;
  }

  providerExists(provider: string): boolean {
    return isBuiltinProvider(provider) || this.isCustomProvider(provider);
  }

  private savedModels(provider: string): string[] {
    return this.db
      .select({ model: providerModels.model })
      .from(providerModels)
      .where(eq(providerModels.provider, provider))
      .orderBy(asc(providerModels.id))
      .all()
      .map((row) => row.model);
  }

  private dedupeModels(models: readonly string[]): string[] {
    const result: string[] = [];
    for (const model of models) {
      if (!result.includes(model)) result.push(model);
    }
    return result;
  }

  hasProviderKey(provider: string): boolean {
    if (isBuiltinProvider(provider)) {
      const meta = this.db
        .select({ provider: providerSettings.provider })
        .from(providerSettings)
        .where(eq(providerSettings.provider, provider))
        .get();
      return (
        meta !== undefined &&
        this.vault.getSecret(PROVIDER_SECRET_SCOPE, provider) !== null
      );
    }
    return (
      this.isCustomProvider(provider) &&
      this.vault.getSecret(PROVIDER_SECRET_SCOPE, provider) !== null
    );
  }

  private getBuiltinProvider(provider: ModelProviderId): ProviderStatus {
    const meta = this.db
      .select()
      .from(providerSettings)
      .where(eq(providerSettings.provider, provider))
      .get();
    const catalog = MODEL_CATALOG[provider];
    const configured = meta !== undefined && this.hasProviderKey(provider);
    return {
      id: provider,
      kind: "builtin",
      label: catalog.label,
      protocol: provider,
      baseUrl: null,
      configured,
      keyMasked: configured && meta ? maskKey(meta.keyLast4) : null,
      headerNames: [],
      updatedAt:
        meta !== undefined ? new Date(meta.updatedAt).toISOString() : null,
      models: this.dedupeModels([
        ...catalog.models,
        ...this.savedModels(provider),
      ]),
      defaultModel: catalog.defaultModel,
      supportsEmbedding: catalog.supportsEmbedding,
    };
  }

  private getCustomProvider(row: CustomProviderRow): ProviderStatus {
    const configured = this.hasProviderKey(row.id);
    const models = this.dedupeModels(this.savedModels(row.id));
    return {
      id: row.id,
      kind: "custom",
      label: row.name,
      protocol: isCustomProtocol(row.protocol)
        ? row.protocol
        : "openai-compatible",
      baseUrl: row.baseUrl,
      configured,
      keyMasked: configured ? maskKey(row.keyLast4) : null,
      headerNames: parseHeaderNames(row.headerNames),
      updatedAt: new Date(row.updatedAt).toISOString(),
      models,
      defaultModel: models[0] ?? "",
      supportsEmbedding: row.protocol === "openai-compatible",
    };
  }

  getProvider(provider: string): ProviderStatus {
    if (isBuiltinProvider(provider)) {
      return this.getBuiltinProvider(provider);
    }
    const row = this.getCustomProviderRow(provider);
    if (!row) {
      throw new AppError(
        404,
        "PROVIDER_NOT_FOUND",
        `Model provider "${provider}" was not found`,
      );
    }
    return this.getCustomProvider(row);
  }

  listProviders(): ProviderStatus[] {
    const builtins = MODEL_PROVIDERS.map((provider) =>
      this.getBuiltinProvider(provider),
    );
    const customs = this.db
      .select()
      .from(customProviders)
      .orderBy(asc(customProviders.createdAt), asc(customProviders.id))
      .all()
      .map((row) => this.getCustomProvider(row));
    return [...builtins, ...customs];
  }

  getRoute(role: ModelRole): ModelRouteStatus {
    const row = this.db
      .select()
      .from(modelRoutes)
      .where(eq(modelRoutes.role, role))
      .get();
    if (!row || !row.provider) {
      return { role, provider: null, model: null, configured: false };
    }
    return {
      role,
      provider: row.provider,
      model: row.model,
      configured: this.hasProviderKey(row.provider),
    };
  }

  getSettings(): ModelSettingsResponse {
    const routes = {} as Record<ModelRole, ModelRouteStatus>;
    for (const role of MODEL_ROLES) {
      routes[role] = this.getRoute(role);
    }
    return {
      providers: this.listProviders(),
      routes,
    };
  }

  setProviderKey(providerRaw: string, apiKey: string): ProviderStatus {
    if (!isBuiltinProvider(providerRaw)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${providerRaw}`,
      );
    }
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new AppError(400, "VALIDATION_ERROR", "API key is required");
    }
    const now = this.nowMs();
    this.vault.putSecret(PROVIDER_SECRET_SCOPE, providerRaw, trimmed);
    this.db
      .insert(providerSettings)
      .values({
        provider: providerRaw,
        keyLast4: trimmed.slice(-4),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: providerSettings.provider,
        set: { keyLast4: trimmed.slice(-4), updatedAt: now },
      })
      .run();

    for (const role of MODEL_ROLES) {
      const existing = this.db
        .select({ role: modelRoutes.role })
        .from(modelRoutes)
        .where(eq(modelRoutes.role, role))
        .get();
      if (!existing) {
        this.db
          .insert(modelRoutes)
          .values({
            role,
            provider: providerRaw,
            model: MODEL_CATALOG[providerRaw].defaultModel,
            updatedAt: now,
          })
          .run();
      }
    }

    return this.getBuiltinProvider(providerRaw);
  }

  deleteProviderKey(providerRaw: string): ProviderStatus {
    if (!isBuiltinProvider(providerRaw)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${providerRaw}`,
      );
    }
    this.vault.deleteSecret(PROVIDER_SECRET_SCOPE, providerRaw);
    this.db
      .delete(providerSettings)
      .where(eq(providerSettings.provider, providerRaw))
      .run();
    return this.getBuiltinProvider(providerRaw);
  }

  createCustomProvider(request: CustomProviderCreateRequest): ProviderStatus {
    const now = this.nowMs();
    let id = "";
    for (;;) {
      id = `custom_${randomBytes(8).toString("hex")}`;
      if (!this.isBuiltinProvider(id) && !this.isCustomProvider(id)) break;
    }
    const headers = normalizeHeaders(request.headers);
    const headerNames = Object.keys(headers);
    this.vault.putSecret(PROVIDER_SECRET_SCOPE, id, request.apiKey.trim());
    if (headerNames.length > 0) {
      this.vault.putSecret(
        PROVIDER_HEADERS_SCOPE,
        id,
        JSON.stringify(headers),
      );
    } else {
      this.vault.deleteSecret(PROVIDER_HEADERS_SCOPE, id);
    }
    this.db
      .insert(customProviders)
      .values({
        id,
        name: request.name.trim(),
        protocol: request.protocol,
        baseUrl: request.baseUrl.trim().replace(/\/+$/, ""),
        headerNames: JSON.stringify(headerNames),
        keyLast4: request.apiKey.trim().slice(-4),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getProvider(id);
  }

  updateCustomProvider(
    provider: string,
    request: CustomProviderUpdateRequest,
  ): ProviderStatus {
    const row = this.getCustomProviderRow(provider);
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
      const headers = normalizeHeaders(request.headers);
      const names = Object.keys(headers);
      headerNamesRaw = JSON.stringify(names);
      if (names.length > 0) {
        this.vault.putSecret(
          PROVIDER_HEADERS_SCOPE,
          provider,
          JSON.stringify(headers),
        );
      } else {
        this.vault.deleteSecret(PROVIDER_HEADERS_SCOPE, provider);
      }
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
    return this.getProvider(provider);
  }

  deleteCustomProvider(provider: string): ProviderStatus {
    const row = this.getCustomProviderRow(provider);
    if (!row) {
      throw new AppError(
        404,
        "PROVIDER_NOT_FOUND",
        `Custom provider "${provider}" was not found`,
      );
    }
    const now = this.nowMs();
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
    return {
      id: row.id,
      kind: "custom",
      label: row.name,
      protocol: isCustomProtocol(row.protocol)
        ? row.protocol
        : "openai-compatible",
      baseUrl: row.baseUrl,
      configured: false,
      keyMasked: null,
      headerNames: [],
      updatedAt: new Date(now).toISOString(),
      models: [],
      defaultModel: "",
      supportsEmbedding: row.protocol === "openai-compatible",
    };
  }

  addProviderModel(providerRaw: string, modelRaw: string): ProviderStatus {
    const provider = providerRaw.trim();
    if (!this.providerExists(provider)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${provider}`,
      );
    }
    const model = modelRaw.trim();
    if (!model) {
      throw new AppError(400, "VALIDATION_ERROR", "Model ID is required");
    }
    this.db
      .insert(providerModels)
      .values({
        provider,
        model,
        createdAt: this.nowMs(),
      })
      .onConflictDoNothing()
      .run();
    return this.getProvider(provider);
  }

  removeProviderModel(providerRaw: string, modelRaw: string): ProviderStatus {
    const provider = providerRaw.trim();
    if (!this.providerExists(provider)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${provider}`,
      );
    }
    const model = modelRaw.trim();
    if (!model) {
      throw new AppError(400, "VALIDATION_ERROR", "Model ID is required");
    }
    this.db
      .delete(providerModels)
      .where(
        and(
          eq(providerModels.provider, provider),
          eq(providerModels.model, model),
        ),
      )
      .run();
    return this.getProvider(provider);
  }

  private endpointForProvider(providerRaw: string): ProviderEndpointConfig & {
    provider: string;
  } {
    const runtime = this.getProviderRuntimeConfig(providerRaw);
    const baseUrl =
      runtime.baseUrl ??
      (runtime.kind === "builtin"
        ? DEFAULT_PROVIDER_BASE_URLS[runtime.id as ModelProviderId]
        : null);
    if (!baseUrl) {
      throw new AppError(
        400,
        "PROVIDER_NOT_CONFIGURED",
        `Provider "${providerRaw}" has no Base URL`,
      );
    }
    return {
      provider: runtime.id,
      protocol: runtime.protocol,
      baseUrl,
      apiKey: runtime.apiKey,
      headers: runtime.headers,
    };
  }

  async fetchProviderModels(
    providerRaw: string,
  ): Promise<ProviderModelsFetchResponse> {
    if (!this.providerExists(providerRaw)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${providerRaw}`,
      );
    }
    const endpoint = this.endpointForProvider(providerRaw);
    try {
      const models = await fetchProviderModels(endpoint);
      return { provider: endpoint.provider, models };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new AppError(502, "MODELS_FETCH_FAILED", detail);
    }
  }

  async testProvider(providerRaw: string): Promise<ProviderTestResponse> {
    if (!this.providerExists(providerRaw)) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${providerRaw}`,
      );
    }
    const endpoint = this.endpointForProvider(providerRaw);
    const result = await probeProviderConnectivity(endpoint);
    return {
      provider: endpoint.provider,
      ok: result.ok,
      latencyMs: result.latencyMs,
      detail: result.detail,
    };
  }

  setRoute(
    roleRaw: string,
    providerRaw: string,
    model: string,
  ): ModelRouteStatus {
    const isMemoryExtractAlias = roleRaw === "memory_extract";
    if (!isModelRole(roleRaw) && !isMemoryExtractAlias) {
      throw new AppError(
        400,
        "UNKNOWN_MODEL_ROLE",
        `Unsupported model role: ${roleRaw}`,
      );
    }
    const storedRole = isMemoryExtractAlias ? "memory_extract" : roleRaw;
    const provider = providerRaw.trim();
    if (!this.providerExists(provider)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Unsupported model provider: ${provider}`,
      );
    }
    if (!this.hasProviderKey(provider)) {
      throw new AppError(
        400,
        "PROVIDER_NOT_CONFIGURED",
        `Provider "${provider}" has no API key in the Vault`,
      );
    }
    const trimmedModel = model.trim();
    if (!trimmedModel) {
      throw new AppError(400, "VALIDATION_ERROR", "Model ID is required");
    }
    this.db
      .insert(modelRoutes)
      .values({
        role: storedRole,
        provider,
        model: trimmedModel,
        updatedAt: this.nowMs(),
      })
      .onConflictDoUpdate({
        target: modelRoutes.role,
        set: {
          provider,
          model: trimmedModel,
          updatedAt: this.nowMs(),
        },
      })
      .run();
    if (isMemoryExtractAlias) {
      return {
        role: "memory",
        provider,
        model: trimmedModel,
        configured: true,
      };
    }
    return this.getRoute(roleRaw);
  }

  resolveRoute(role: ModelRole): ResolvedModelRoute {
    const route = this.getRoute(role);
    if (!route.provider || !route.model) {
      throw new AppError(
        400,
        "MODEL_NOT_CONFIGURED",
        `No model is configured for the ${role} role. Add a provider key and model route in Settings.`,
      );
    }
    if (!this.providerExists(route.provider)) {
      throw new AppError(
        400,
        "MODEL_NOT_CONFIGURED",
        `The provider "${route.provider}" for the ${role} role no longer exists. Update it in Settings.`,
      );
    }
    if (!this.hasProviderKey(route.provider)) {
      throw new AppError(
        400,
        "MODEL_NOT_CONFIGURED",
        `The API key for provider "${route.provider}" is missing from the Vault. Update it in Settings.`,
      );
    }
    return { role, provider: route.provider, model: route.model };
  }

  getProviderApiKey(provider: string): string {
    const secret = this.vault.getSecret(PROVIDER_SECRET_SCOPE, provider);
    if (!secret) {
      throw new AppError(
        400,
        "PROVIDER_NOT_CONFIGURED",
        `Provider "${provider}" has no API key in the Vault`,
      );
    }
    return secret;
  }

  getProviderRuntimeConfig(provider: string): ProviderRuntimeConfig {
    if (isBuiltinProvider(provider)) {
      return {
        id: provider,
        kind: "builtin",
        protocol: provider,
        baseUrl: null,
        headers: {},
        apiKey: this.getProviderApiKey(provider),
      };
    }
    const row = this.getCustomProviderRow(provider);
    if (!row) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${provider}`,
      );
    }
    const headersRaw = this.vault.getSecret(PROVIDER_HEADERS_SCOPE, provider);
    return {
      id: row.id,
      kind: "custom",
      protocol: isCustomProtocol(row.protocol)
        ? row.protocol
        : "openai-compatible",
      baseUrl: row.baseUrl,
      headers: parseHeadersSecret(headersRaw),
      apiKey: this.getProviderApiKey(provider),
    };
  }
}
