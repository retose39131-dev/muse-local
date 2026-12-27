import { eq } from "drizzle-orm";
import {
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  MODEL_ROLES,
  type CustomProviderCreateRequest,
  type CustomProviderUpdateRequest,
  type ModelProviderId,
  type ModelRole,
  type ModelRouteStatus,
  type ModelSettingsResponse,
  type ProviderModelsFetchResponse,
  type ProviderStatus,
  type ProviderTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { providerSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  CustomProviderStore,
  isBuiltinProvider as isBuiltinModelProvider,
  isCustomProtocol,
  parseProviderHeaderNames,
  type CustomProviderRow,
} from "./custom-provider-store.js";
import {
  ModelRouteStore,
  type ProviderRuntimeConfig,
  type ResolvedModelRoute,
} from "./model-route-store.js";

export {
  PROVIDER_HEADERS_SCOPE,
  PROVIDER_SECRET_SCOPE,
} from "./custom-provider-store.js";
export type {
  ProviderRuntimeConfig,
  ResolvedModelRoute,
} from "./model-route-store.js";

function maskKey(last4: string): string {
  return `••••••••${last4}`;
}

export class ModelSettingsService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly customProviders: CustomProviderStore;
  private readonly routes: ModelRouteStore;

  constructor(
    db: MuseDatabase,
    vault: Vault,
    options: { clock?: () => Date } = {},
  ) {
    this.db = db;
    const clock = options.clock ?? (() => new Date());
    this.clock = clock;
    this.customProviders = new CustomProviderStore({ db, vault, clock });
    this.routes = new ModelRouteStore({
      db,
      vault,
      clock,
      customProviders: this.customProviders,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  isBuiltinProvider(provider: string): provider is ModelProviderId {
    return isBuiltinModelProvider(provider);
  }

  isCustomProvider(provider: string): boolean {
    return this.customProviders.isCustomProvider(provider);
  }

  providerExists(provider: string): boolean {
    return this.routes.providerExists(provider);
  }

  hasProviderKey(provider: string): boolean {
    return this.routes.hasProviderKey(provider);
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
      models: this.customProviders.dedupeModels([
        ...catalog.models,
        ...this.customProviders.savedModels(provider),
      ]),
      defaultModel: catalog.defaultModel,
      supportsEmbedding: catalog.supportsEmbedding,
    };
  }

  private getCustomProvider(row: CustomProviderRow): ProviderStatus {
    const configured = this.hasProviderKey(row.id);
    const models = this.customProviders.dedupeModels(
      this.customProviders.savedModels(row.id),
    );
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
      headerNames: parseProviderHeaderNames(row.headerNames),
      updatedAt: new Date(row.updatedAt).toISOString(),
      models,
      defaultModel: models[0] ?? "",
      supportsEmbedding: row.protocol === "openai-compatible",
    };
  }

  getProvider(provider: string): ProviderStatus {
    if (isBuiltinModelProvider(provider)) {
      return this.getBuiltinProvider(provider);
    }
    const row = this.customProviders.getRow(provider);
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
    const customs = this.customProviders
      .listRows()
      .map((row) => this.getCustomProvider(row));
    return [...builtins, ...customs];
  }

  getRoute(role: ModelRole): ModelRouteStatus {
    return this.routes.getRoute(role);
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
    this.routes.setProviderKey(providerRaw, apiKey);
    return this.getProvider(providerRaw);
  }

  deleteProviderKey(providerRaw: string): ProviderStatus {
    this.routes.deleteProviderKey(providerRaw);
    return this.getProvider(providerRaw);
  }

  createCustomProvider(request: CustomProviderCreateRequest): ProviderStatus {
    const row = this.customProviders.create(request);
    return this.getProvider(row.id);
  }

  updateCustomProvider(
    provider: string,
    request: CustomProviderUpdateRequest,
  ): ProviderStatus {
    this.customProviders.update(provider, request);
    return this.getProvider(provider);
  }

  deleteCustomProvider(provider: string): ProviderStatus {
    const now = this.nowMs();
    const row = this.customProviders.delete(provider);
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
    this.customProviders.addModel(provider, model, this.nowMs());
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
    this.customProviders.removeModel(provider, model);
    return this.getProvider(provider);
  }

  fetchProviderModels(
    providerRaw: string,
  ): Promise<ProviderModelsFetchResponse> {
    return this.routes.fetchProviderModels(providerRaw);
  }

  testProvider(providerRaw: string): Promise<ProviderTestResponse> {
    return this.routes.testProvider(providerRaw);
  }

  setRoute(
    roleRaw: string,
    providerRaw: string,
    model: string,
  ): ModelRouteStatus {
    return this.routes.setRoute(roleRaw, providerRaw, model);
  }

  resolveRoute(role: ModelRole): ResolvedModelRoute {
    return this.routes.resolveRoute(role);
  }

  getProviderApiKey(provider: string): string {
    return this.routes.getProviderApiKey(provider);
  }

  getProviderRuntimeConfig(provider: string): ProviderRuntimeConfig {
    return this.routes.getProviderRuntimeConfig(provider);
  }
}
