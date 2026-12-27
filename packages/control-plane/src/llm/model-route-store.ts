import { eq } from "drizzle-orm";
import {
  MODEL_CATALOG,
  MODEL_ROLES,
  type ModelProviderId,
  type ModelRole,
  type ModelRouteStatus,
  type ProviderKind,
  type ProviderModelsFetchResponse,
  type ProviderProtocol,
  type ProviderTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { modelRoutes, providerSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  DEFAULT_PROVIDER_BASE_URLS,
  fetchProviderModels as fetchRemoteProviderModels,
  probeProviderConnectivity,
  type ProviderEndpointConfig,
} from "./remote-models.js";
import {
  PROVIDER_SECRET_SCOPE,
  isBuiltinProvider,
  isCustomProtocol,
  type CustomProviderStore,
} from "./custom-provider-store.js";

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

export interface ModelRouteStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  customProviders: CustomProviderStore;
}

function isModelRole(value: string): value is ModelRole {
  return (MODEL_ROLES as readonly string[]).includes(value);
}

export class ModelRouteStore {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly customProviders: CustomProviderStore;

  constructor(options: ModelRouteStoreOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
    this.customProviders = options.customProviders;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  providerExists(provider: string): boolean {
    return (
      isBuiltinProvider(provider) ||
      this.customProviders.isCustomProvider(provider)
    );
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
      this.customProviders.isCustomProvider(provider) &&
      this.vault.getSecret(PROVIDER_SECRET_SCOPE, provider) !== null
    );
  }

  setProviderKey(providerRaw: string, apiKey: string): void {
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
  }

  deleteProviderKey(providerRaw: string): void {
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
    return this.getRoute(roleRaw as ModelRole);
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
    const row = this.customProviders.getRow(provider);
    if (!row) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported model provider: ${provider}`,
      );
    }
    return {
      id: row.id,
      kind: "custom",
      protocol: isCustomProtocol(row.protocol)
        ? row.protocol
        : "openai-compatible",
      baseUrl: row.baseUrl,
      headers: this.customProviders.getHeadersSecret(provider),
      apiKey: this.getProviderApiKey(provider),
    };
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
      const models = await fetchRemoteProviderModels(endpoint);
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
}
