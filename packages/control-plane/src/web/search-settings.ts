import { eq } from "drizzle-orm";
import type {
  SearchProvider,
  SearchSettingsResponse,
  SearchSettingsUpdateRequest,
  SearchTestResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { searchSettings } from "../db/schema.js";
import type { Vault } from "../vault/vault.js";
import { SearchProviderError, type SearchResultItem } from "./providers.js";
import {
  buildSearchActionPreview,
  executeConfiguredSearch,
  isSearchProvider,
  isSearchProviderConfigured,
  maskSearchSecret,
  parseSearchSettingsUpdate,
  probeConfiguredSearchProvider,
  type SearchProviderConfigSnapshot,
} from "./search-provider-client.js";

export const SEARCH_SECRET_SCOPE = "search";

type SearchSettingsRow = typeof searchSettings.$inferSelect;

export interface SearchSettingsServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock?: () => Date;
  fetchImpl?: typeof fetch;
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

  private resolveConfig(
    providerOverride?: SearchProvider,
  ): SearchProviderConfigSnapshot {
    const row = this.getRow();
    const provider =
      providerOverride ??
      (isSearchProvider(row.provider) ? row.provider : "duckduckgo");
    return {
      provider,
      searxngUrl: row.searxngUrl,
      apiKey: this.providerKey(provider),
    };
  }

  getApiKey(provider: SearchProvider): string | null {
    return this.providerKey(provider);
  }

  isConfigured(row: SearchSettingsRow, provider: SearchProvider): boolean {
    return isSearchProviderConfigured({
      provider,
      searxngUrl: row.searxngUrl,
      apiKey: this.providerKey(provider),
    });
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
      apiKeyMasked: maskSearchSecret(activeKey),
      keys: {
        tavily: {
          configured: tavilyKey !== null,
          apiKeyMasked: maskSearchSecret(tavilyKey),
        },
        brave: {
          configured: braveKey !== null,
          apiKeyMasked: maskSearchSecret(braveKey),
        },
      },
    };
  }

  update(request: SearchSettingsUpdateRequest): SearchSettingsResponse {
    const existing = this.readRow();
    const { provider, searxngUrl, keyMutations } = parseSearchSettingsUpdate(
      request,
      existing,
    );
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
    return executeConfiguredSearch({
      config: this.resolveConfig(options.provider),
      query: trimmed,
      maxResults: options.maxResults,
      signal: options.signal,
      fetchImpl: this.fetchFn(),
    });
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
    return buildSearchActionPreview({
      provider,
      searxngUrl: row.searxngUrl,
      query,
      maxResults: options.maxResults,
    });
  }

  test(
    request: { provider?: SearchProvider; query?: string } = {},
  ): Promise<SearchTestResponse> {
    return probeConfiguredSearchProvider({
      config: this.resolveConfig(request.provider),
      query: request.query,
      fetchImpl: this.fetchFn(),
    });
  }
}
