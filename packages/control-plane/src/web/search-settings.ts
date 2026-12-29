import { eq } from "drizzle-orm";
import {
  SEARCH_PROVIDERS,
  type SearchProvider,
  type SearchSettingsResponse,
  type SearchSettingsUpdateRequest,
  type SearchTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { searchSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  buildSearchRequest,
  executeSearchRequest,
  SearchProviderError,
  type SearchResultItem,
} from "./providers.js";

export const SEARCH_SECRET_SCOPE = "search";

type SearchSettingsRow = typeof searchSettings.$inferSelect;

export interface SearchSettingsServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock?: () => Date;
  fetchImpl?: typeof fetch;
}

function isSearchProvider(value: string): value is SearchProvider {
  return (SEARCH_PROVIDERS as readonly string[]).includes(value);
}

function maskSecret(secret: string | null): string | null {
  if (!secret) return null;
  const last4 = secret.slice(-4);
  return `••••••••${last4}`;
}

function normalizeUrl(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : null;
}

export class SearchSettingsService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly fetchImpl?: typeof fetch;

  constructor(options: SearchSettingsServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock ?? (() => new Date());
    this.fetchImpl = options.fetchImpl;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private fetchFn(): typeof fetch {
    if (this.fetchImpl) return this.fetchImpl;
    return (input, init) => globalThis.fetch(input, init);
  }

  private readRow(): SearchSettingsRow | undefined {
    return this.db
      .select()
      .from(searchSettings)
      .where(eq(searchSettings.id, 1))
      .get();
  }

  private getRow(): SearchSettingsRow {
    const existing = this.readRow();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(searchSettings)
      .values({
        id: 1,
        provider: "duckduckgo",
        searxngUrl: null,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.readRow();
    if (!created) throw new Error("Unable to initialize search settings");
    return created;
  }

  private providerKey(provider: SearchProvider): string | null {
    if (provider === "tavily" || provider === "brave") {
      return this.vault.getSecret(SEARCH_SECRET_SCOPE, provider);
    }
    return null;
  }

  getApiKey(provider: SearchProvider): string | null {
    return this.providerKey(provider);
  }

  isConfigured(row: SearchSettingsRow, provider: SearchProvider): boolean {
    if (provider === "duckduckgo") return true;
    if (provider === "searxng") return Boolean(row.searxngUrl);
    return Boolean(this.providerKey(provider));
  }

  getSettings(): SearchSettingsResponse {
    const row = this.getRow();
    const provider = isSearchProvider(row.provider)
      ? row.provider
      : "duckduckgo";
    const activeKey = this.providerKey(provider);
    const tavilyKey = this.providerKey("tavily");
    const braveKey = this.providerKey("brave");
    return {
      provider,
      searxngUrl: row.searxngUrl,
      endpoint: row.searxngUrl,
      configured: this.isConfigured(row, provider),
      hasApiKey: activeKey !== null,
      apiKeyMasked: maskSecret(activeKey),
      keys: {
        tavily: {
          configured: tavilyKey !== null,
          apiKeyMasked: maskSecret(tavilyKey),
        },
        brave: {
          configured: braveKey !== null,
          apiKeyMasked: maskSecret(braveKey),
        },
      },
    };
  }

  update(request: SearchSettingsUpdateRequest): SearchSettingsResponse {
    if (request.provider !== undefined && !isSearchProvider(request.provider)) {
      throw new AppError(400, "VALIDATION_ERROR", "Unsupported search provider");
    }
    const existing = this.readRow();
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
        ? normalizeUrl(urlInput)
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
    const rawKeyUpdates: Array<["tavily" | "brave", string | null | undefined]> = [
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
        rawKeyUpdates.push([provider, request.apiKey]);
      } else {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "apiKey can only be configured for tavily or brave search providers",
        );
      }
    }
    const keyMutations: Array<["tavily" | "brave", string | null]> = [];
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
    const now = this.nowMs();
    return this.db.transaction(() => {
      for (const [keyProvider, value] of keyMutations) {
        if (value === null) {
          this.vault.deleteSecret(SEARCH_SECRET_SCOPE, keyProvider);
        } else {
          this.vault.putSecret(SEARCH_SECRET_SCOPE, keyProvider, value);
        }
      }
      this.db
        .insert(searchSettings)
        .values({
          id: 1,
          provider,
          searxngUrl,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: searchSettings.id,
          set: { provider, searxngUrl, updatedAt: now },
        })
        .run();
      return this.getSettings();
    });
  }

  private async executeSearch(
    query: string,
    options: {
      provider?: SearchProvider;
      maxResults?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<{ provider: SearchProvider; results: SearchResultItem[] }> {
    const row = this.getRow();
    const provider =
      options.provider ??
      (isSearchProvider(row.provider) ? row.provider : "duckduckgo");
    if (!this.isConfigured(row, provider)) {
      throw new SearchProviderError(
        "SEARCH_NOT_CONFIGURED",
        provider === "searxng"
          ? "SearXNG endpoint is not configured"
          : `Search provider "${provider}" has no API key in the Vault`,
      );
    }
    const results = await executeSearchRequest({
      provider,
      query,
      maxResults: Math.min(Math.max(options.maxResults ?? 5, 1), 10),
      searxngUrl: row.searxngUrl,
      apiKey: this.providerKey(provider),
      fetchImpl: this.fetchFn(),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return { provider, results };
  }

  search(
    query: string,
    options: {
      provider?: SearchProvider;
      maxResults?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<{ provider: SearchProvider; results: SearchResultItem[] }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return Promise.reject(
        new SearchProviderError("VALIDATION_ERROR", "Search query is required"),
      );
    }
    return this.executeSearch(trimmed, options);
  }

  /** Builds the outbound request metadata used by Sentinel policy evaluation. */
  previewAction(
    query: string,
    options: { provider?: SearchProvider; maxResults?: number } = {},
  ): { host: string; method: "GET" | "POST"; path: string; url: string } {
    const row = this.getRow();
    const provider =
      options.provider ??
      (isSearchProvider(row.provider) ? row.provider : "duckduckgo");
    const request = buildSearchRequest({
      provider,
      query: query || "query",
      maxResults: options.maxResults ?? 5,
      searxngUrl: row.searxngUrl,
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

  async test(
    request: { provider?: SearchProvider; query?: string } = {},
  ): Promise<SearchTestResponse> {
    const row = this.getRow();
    const provider =
      request.provider ??
      (isSearchProvider(row.provider) ? row.provider : "duckduckgo");
    if (!this.isConfigured(row, provider)) {
      throw new AppError(
        400,
        "SEARCH_PROVIDER_NOT_CONFIGURED",
        provider === "searxng"
          ? "SearXNG endpoint is not configured"
          : `Search provider "${provider}" has no API key in the Vault`,
      );
    }
    const started = Date.now();
    try {
      const { results } = await this.executeSearch(
        request.query?.trim() || "Muse Local",
        { provider, maxResults: 1 },
      );
      return {
        provider,
        ok: true,
        latencyMs: Date.now() - started,
        detail: `Search returned ${results.length} result(s)`,
        resultCount: results.length,
      };
    } catch (error) {
      return {
        provider,
        ok: false,
        latencyMs: Date.now() - started,
        detail: error instanceof Error ? error.message : String(error),
        resultCount: 0,
      };
    }
  }
}
