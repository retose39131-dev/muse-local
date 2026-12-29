import {
  SEARCH_PROVIDERS,
  type SearchProvider,
  type SearchSettingsUpdateRequest,
  type SearchTestResponse,
} from "@muse/shared";
import { AppError } from "../errors.js";
import {
  buildSearchRequest,
  executeSearchRequest,
  SearchProviderError,
  type SearchResultItem,
} from "./providers.js";

export type SearchApiKeyProvider = "tavily" | "brave";

export interface SearchProviderConfigSnapshot {
  provider: SearchProvider;
  searxngUrl: string | null;
  apiKey: string | null;
}

export interface NormalizedSearchSettingsUpdate {
  provider: SearchProvider;
  searxngUrl: string | null;
  keyMutations: Array<[SearchApiKeyProvider, string | null]>;
}

export function isSearchProvider(value: string): value is SearchProvider {
  return (SEARCH_PROVIDERS as readonly string[]).includes(value);
}

export function maskSearchSecret(secret: string | null): string | null {
  if (!secret) return null;
  return `••••••••${secret.slice(-4)}`;
}

export function normalizeSearchUrl(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : null;
}

export function isSearchProviderConfigured(
  config: SearchProviderConfigSnapshot,
): boolean {
  if (config.provider === "duckduckgo") return true;
  if (config.provider === "searxng") return Boolean(config.searxngUrl);
  return Boolean(config.apiKey);
}

export function formatSearchNotConfiguredMessage(
  provider: SearchProvider,
): string {
  return provider === "searxng"
    ? "SearXNG endpoint is not configured"
    : `Search provider "${provider}" has no API key in the Vault`;
}

export function parseSearchSettingsUpdate(
  request: SearchSettingsUpdateRequest,
  existing: { provider: string; searxngUrl: string | null } | undefined,
): NormalizedSearchSettingsUpdate {
  if (request.provider !== undefined && !isSearchProvider(request.provider)) {
    throw new AppError(400, "VALIDATION_ERROR", "Unsupported search provider");
  }
  const provider =
    request.provider ??
    (existing && isSearchProvider(existing.provider)
      ? existing.provider
      : "duckduckgo");
  const urlInput =
    request.searxngUrl !== undefined
      ? request.searxngUrl
      : request.baseUrl !== undefined
        ? request.baseUrl
        : request.endpoint;
  const searxngUrl =
    urlInput !== undefined
      ? normalizeSearchUrl(urlInput)
      : (existing?.searxngUrl ?? null);
  if (searxngUrl) {
    let parsed: URL;
    try {
      parsed = new URL(searxngUrl);
    } catch {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "SearXNG endpoint must be a valid URL",
      );
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "SearXNG endpoint must use http or https",
      );
    }
  }
  if (provider === "searxng" && !searxngUrl) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "SearXNG endpoint is required when selecting searxng",
    );
  }
  const rawKeyUpdates: Array<[SearchApiKeyProvider, string | null | undefined]> = [
    ["tavily", request.tavilyApiKey],
    ["brave", request.braveApiKey],
  ];
  if (request.apiKey !== undefined) {
    if (provider === "tavily" || provider === "brave") {
      const specificKey =
        provider === "tavily" ? request.tavilyApiKey : request.braveApiKey;
      const normalizedAlias =
        request.apiKey === null ? null : request.apiKey.trim();
      const normalizedSpecific =
        specificKey === undefined
          ? undefined
          : specificKey === null
            ? null
            : specificKey.trim();
      if (
        normalizedSpecific !== undefined &&
        normalizedSpecific !== normalizedAlias
      ) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `Conflicting apiKey and ${provider}ApiKey values cannot be submitted together`,
        );
      }
      if (normalizedSpecific === undefined) {
        rawKeyUpdates.push([provider, request.apiKey]);
      }
    } else {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "apiKey can only be configured for tavily or brave search providers",
      );
    }
  }
  const keyMutations: Array<[SearchApiKeyProvider, string | null]> = [];
  for (const [keyProvider, value] of rawKeyUpdates) {
    if (value === undefined) continue;
    if (value === null) {
      keyMutations.push([keyProvider, null]);
      continue;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      throw new AppError(400, "VALIDATION_ERROR", "Search API key is required");
    }
    keyMutations.push([keyProvider, trimmed]);
  }
  return { provider, searxngUrl, keyMutations };
}

export async function executeConfiguredSearch(input: {
  config: SearchProviderConfigSnapshot;
  query: string;
  maxResults?: number;
  signal?: AbortSignal;
  fetchImpl: typeof fetch;
}): Promise<{ provider: SearchProvider; results: SearchResultItem[] }> {
  const { config } = input;
  if (!isSearchProviderConfigured(config)) {
    throw new SearchProviderError(
      "SEARCH_NOT_CONFIGURED",
      formatSearchNotConfiguredMessage(config.provider),
    );
  }
  const results = await executeSearchRequest({
    provider: config.provider,
    query: input.query,
    maxResults: Math.min(Math.max(input.maxResults ?? 5, 1), 10),
    searxngUrl: config.searxngUrl,
    apiKey: config.apiKey,
    fetchImpl: input.fetchImpl,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  return { provider: config.provider, results };
}

export function buildSearchActionPreview(input: {
  provider: SearchProvider;
  searxngUrl: string | null;
  query: string;
  maxResults?: number;
}): { host: string; method: "GET" | "POST"; path: string; url: string } {
  const request = buildSearchRequest({
    provider: input.provider,
    query: input.query || "query",
    maxResults: input.maxResults ?? 5,
    searxngUrl: input.searxngUrl,
    apiKey: null,
  });
  const parsed = new URL(request.url);
  return {
    host: parsed.hostname,
    method: request.method,
    path: parsed.pathname,
    url: request.url,
  };
}

export async function probeConfiguredSearchProvider(input: {
  config: SearchProviderConfigSnapshot;
  query?: string;
  fetchImpl: typeof fetch;
}): Promise<SearchTestResponse> {
  const { config } = input;
  if (!isSearchProviderConfigured(config)) {
    throw new AppError(
      400,
      "SEARCH_PROVIDER_NOT_CONFIGURED",
      formatSearchNotConfiguredMessage(config.provider),
    );
  }
  const started = Date.now();
  try {
    const { results } = await executeConfiguredSearch({
      config,
      query: input.query?.trim() || "Muse Local",
      maxResults: 1,
      fetchImpl: input.fetchImpl,
    });
    return {
      provider: config.provider,
      ok: true,
      latencyMs: Date.now() - started,
      detail: `Search returned ${results.length} result(s)`,
      resultCount: results.length,
    };
  } catch (error) {
    return {
      provider: config.provider,
      ok: false,
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message : String(error),
      resultCount: 0,
    };
  }
}
