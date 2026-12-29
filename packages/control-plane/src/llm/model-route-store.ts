import { eq } from "drizzle-orm";
import {
  MODEL_CATALOG,
  MODEL_ROLES,
  type ModelRole,
  type ModelRouteStatus,
  type ProviderModelsFetchResponse,
  type ProviderTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { modelRoutes, providerSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  PROVIDER_SECRET_SCOPE,
  isBuiltinProvider,
  type CustomProviderStore,
} from "./custom-provider-store.js";
import {
  assertBuiltinProvider,
  assertResolvedModelRoute,
  fetchModelsForProvider,
  getProviderApiKeyFromVault,
  isKnownProvider,
  resolveProviderRuntimeConfig,
  testProviderConnectivity,
  validateModelRouteInput,
  type ProviderRuntimeConfig,
  type ProviderRuntimeDeps,
} from "./provider-runtime.js";

export type { ProviderRuntimeConfig } from "./provider-runtime.js";

export interface ResolvedModelRoute {
  role: ModelRole;
  provider: string;
  model: string;
}

export interface ModelRouteStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  customProviders: CustomProviderStore;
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

  private runtimeDeps(): ProviderRuntimeDeps {
    return { vault: this.vault, customProviders: this.customProviders };
  }

  providerExists(provider: string): boolean {
    return isKnownProvider(this.customProviders, provider);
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
    const provider = assertBuiltinProvider(providerRaw);
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new AppError(400, "VALIDATION_ERROR", "API key is required");
    }
    const now = this.nowMs();
    this.db.transaction(() => {
      this.vault.putSecret(PROVIDER_SECRET_SCOPE, provider, trimmed);
      this.db
        .insert(providerSettings)
        .values({
          provider,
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
              provider,
              model: MODEL_CATALOG[provider].defaultModel,
              updatedAt: now,
            })
            .run();
        }
      }
    });
  }

  deleteProviderKey(providerRaw: string): void {
    const provider = assertBuiltinProvider(providerRaw);
    this.db.transaction(() => {
      this.vault.deleteSecret(PROVIDER_SECRET_SCOPE, provider);
      this.db
        .delete(providerSettings)
        .where(eq(providerSettings.provider, provider))
        .run();
    });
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
    const validated = validateModelRouteInput({
      roleRaw,
      providerRaw,
      model,
      providerExists: (p) => this.providerExists(p),
      hasProviderKey: (p) => this.hasProviderKey(p),
    });
    const now = this.nowMs();
    this.db
      .insert(modelRoutes)
      .values({
        role: validated.storedRole,
        provider: validated.provider,
        model: validated.model,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: modelRoutes.role,
        set: {
          provider: validated.provider,
          model: validated.model,
          updatedAt: now,
        },
      })
      .run();
    if (validated.isMemoryExtractAlias) {
      return {
        role: "memory",
        provider: validated.provider,
        model: validated.model,
        configured: true,
      };
    }
    return this.getRoute(roleRaw as ModelRole);
  }

  resolveRoute(role: ModelRole): ResolvedModelRoute {
    return assertResolvedModelRoute({
      role,
      route: this.getRoute(role),
      providerExists: (p) => this.providerExists(p),
      hasProviderKey: (p) => this.hasProviderKey(p),
    });
  }

  getProviderApiKey(provider: string): string {
    return getProviderApiKeyFromVault(this.vault, provider);
  }

  getProviderRuntimeConfig(provider: string): ProviderRuntimeConfig {
    return resolveProviderRuntimeConfig(this.runtimeDeps(), provider);
  }

  fetchProviderModels(
    providerRaw: string,
  ): Promise<ProviderModelsFetchResponse> {
    return fetchModelsForProvider(this.runtimeDeps(), providerRaw);
  }

  testProvider(providerRaw: string): Promise<ProviderTestResponse> {
    return testProviderConnectivity(this.runtimeDeps(), providerRaw);
  }
}
