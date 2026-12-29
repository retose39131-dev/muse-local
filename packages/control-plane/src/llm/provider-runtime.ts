import {
  MODEL_ROLES,
  type ModelProviderId,
  type ModelRole,
  type ModelRouteStatus,
  type ProviderKind,
  type ProviderModelsFetchResponse,
  type ProviderProtocol,
  type ProviderTestResponse,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  PROVIDER_SECRET_SCOPE,
  isBuiltinProvider,
  isCustomProtocol,
  type CustomProviderStore,
} from "./custom-provider-store.js";
import {
  DEFAULT_PROVIDER_BASE_URLS,
  fetchProviderModels as fetchRemoteProviderModels,
  probeProviderConnectivity,
  type ProviderEndpointConfig,
} from "./remote-models.js";

export interface ProviderRuntimeConfig {
  id: string;
  kind: ProviderKind;
  protocol: ProviderProtocol;
  baseUrl: string | null;
  headers: Record<string, string>;
  apiKey: string;
}

export interface ProviderRuntimeDeps {
  vault: Vault;
  customProviders: Pick<
    CustomProviderStore,
    "isCustomProvider" | "getRow" | "getHeadersSecret"
  >;
}

export function isModelRole(value: string): value is ModelRole {
  return (MODEL_ROLES as readonly string[]).includes(value);
}

export function assertBuiltinProvider(providerRaw: string): ModelProviderId {
  if (!isBuiltinProvider(providerRaw)) {
    throw new AppError(
      400,
      "UNKNOWN_PROVIDER",
      `Unsupported model provider: ${providerRaw}`,
    );
  }
  return providerRaw;
}

export function isKnownProvider(
  customProviders: Pick<CustomProviderStore, "isCustomProvider">,
  provider: string,
): boolean {
  return (
    isBuiltinProvider(provider) || customProviders.isCustomProvider(provider)
  );
}

export function validateModelRouteInput(input: {
  roleRaw: string;
  providerRaw: string;
  model: string;
  providerExists: (provider: string) => boolean;
  hasProviderKey: (provider: string) => boolean;
}): {
  storedRole: string;
  isMemoryExtractAlias: boolean;
  provider: string;
  model: string;
} {
  const isMemoryExtractAlias = input.roleRaw === "memory_extract";
  if (!isModelRole(input.roleRaw) && !isMemoryExtractAlias) {
    throw new AppError(
      400,
      "UNKNOWN_MODEL_ROLE",
      `Unsupported model role: ${input.roleRaw}`,
    );
  }
  const provider = input.providerRaw.trim();
  if (!input.providerExists(provider)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Unsupported model provider: ${provider}`,
    );
  }
  if (!input.hasProviderKey(provider)) {
    throw new AppError(
      400,
      "PROVIDER_NOT_CONFIGURED",
      `Provider "${provider}" has no API key in the Vault`,
    );
  }
  const model = input.model.trim();
  if (!model) {
    throw new AppError(400, "VALIDATION_ERROR", "Model ID is required");
  }
  return {
    storedRole: isMemoryExtractAlias ? "memory_extract" : input.roleRaw,
    isMemoryExtractAlias,
    provider,
    model,
  };
}

export function assertResolvedModelRoute(input: {
  role: ModelRole;
  route: ModelRouteStatus;
  providerExists: (provider: string) => boolean;
  hasProviderKey: (provider: string) => boolean;
}): { role: ModelRole; provider: string; model: string } {
  if (!input.route.provider || !input.route.model) {
    throw new AppError(
      400,
      "MODEL_NOT_CONFIGURED",
      `No model is configured for the ${input.role} role. Add a provider key and model route in Settings.`,
    );
  }
  if (!input.providerExists(input.route.provider)) {
    throw new AppError(
      400,
      "MODEL_NOT_CONFIGURED",
      `The provider "${input.route.provider}" for the ${input.role} role no longer exists. Update it in Settings.`,
    );
  }
  if (!input.hasProviderKey(input.route.provider)) {
    throw new AppError(
      400,
      "MODEL_NOT_CONFIGURED",
      `The API key for provider "${input.route.provider}" is missing from the Vault. Update it in Settings.`,
    );
  }
  return {
    role: input.role,
    provider: input.route.provider,
    model: input.route.model,
  };
}

export function getProviderApiKeyFromVault(
  vault: Vault,
  provider: string,
): string {
  const secret = vault.getSecret(PROVIDER_SECRET_SCOPE, provider);
  if (!secret) {
    throw new AppError(
      400,
      "PROVIDER_NOT_CONFIGURED",
      `Provider "${provider}" has no API key in the Vault`,
    );
  }
  return secret;
}

export function resolveProviderRuntimeConfig(
  deps: ProviderRuntimeDeps,
  provider: string,
): ProviderRuntimeConfig {
  if (isBuiltinProvider(provider)) {
    return {
      id: provider,
      kind: "builtin",
      protocol: provider,
      baseUrl: null,
      headers: {},
      apiKey: getProviderApiKeyFromVault(deps.vault, provider),
    };
  }
  const row = deps.customProviders.getRow(provider);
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
    headers: deps.customProviders.getHeadersSecret(provider),
    apiKey: getProviderApiKeyFromVault(deps.vault, provider),
  };
}

export function resolveProviderEndpoint(
  deps: ProviderRuntimeDeps,
  providerRaw: string,
): ProviderEndpointConfig & { provider: string } {
  const runtime = resolveProviderRuntimeConfig(deps, providerRaw);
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

export async function fetchModelsForProvider(
  deps: ProviderRuntimeDeps,
  providerRaw: string,
): Promise<ProviderModelsFetchResponse> {
  if (!isKnownProvider(deps.customProviders, providerRaw)) {
    throw new AppError(
      400,
      "UNKNOWN_PROVIDER",
      `Unsupported model provider: ${providerRaw}`,
    );
  }
  const endpoint = resolveProviderEndpoint(deps, providerRaw);
  try {
    const models = await fetchRemoteProviderModels(endpoint);
    return { provider: endpoint.provider, models };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new AppError(502, "MODELS_FETCH_FAILED", detail);
  }
}

export async function testProviderConnectivity(
  deps: ProviderRuntimeDeps,
  providerRaw: string,
): Promise<ProviderTestResponse> {
  if (!isKnownProvider(deps.customProviders, providerRaw)) {
    throw new AppError(
      400,
      "UNKNOWN_PROVIDER",
      `Unsupported model provider: ${providerRaw}`,
    );
  }
  const endpoint = resolveProviderEndpoint(deps, providerRaw);
  const result = await probeProviderConnectivity(endpoint);
  return {
    provider: endpoint.provider,
    ok: result.ok,
    latencyMs: result.latencyMs,
    detail: result.detail,
  };
}
