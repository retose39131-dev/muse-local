import type { SearchProvider } from "@muse/shared";
import {
  parseDuckDuckGoHtml,
  parseSearchJsonResults,
  SearchProviderError,
  type SearchResultItem,
} from "./provider-parsers.js";

export { parseDuckDuckGoHtml, SearchProviderError } from "./provider-parsers.js";
export type { SearchResultItem } from "./provider-parsers.js";

export interface SearchRequestConfig {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body: string | null;
}

export const SEARCH_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export function normalizeSearxngSearchUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (/\/search$/i.test(trimmed)) return trimmed;
  return `${trimmed}/search`;
}

export function buildSearchRequest(input: {
  provider: SearchProvider;
  query: string;
  maxResults: number;
  searxngUrl: string | null;
  apiKey: string | null;
}): SearchRequestConfig {
  const query = input.query.trim();
  const count = Math.min(Math.max(input.maxResults, 1), 10);
  switch (input.provider) {
    case "duckduckgo":
      return {
        url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": SEARCH_USER_AGENT,
        },
        body: null,
      };
    case "tavily":
      return {
        url: "https://api.tavily.com/search",
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${input.apiKey ?? ""}`,
        },
        body: JSON.stringify({
          api_key: input.apiKey ?? "",
          query,
          max_results: count,
          search_depth: "basic",
          include_answer: false,
        }),
      };
    case "brave":
      return {
        url: `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`,
        method: "GET",
        headers: {
          accept: "application/json",
          "x-subscription-token": input.apiKey ?? "",
        },
        body: null,
      };
    case "searxng": {
      const endpoint = input.searxngUrl?.trim();
      if (!endpoint) {
        throw new SearchProviderError(
          "SEARCH_NOT_CONFIGURED",
          "SearXNG endpoint is not configured",
        );
      }
      const url = new URL(normalizeSearxngSearchUrl(endpoint));
      url.searchParams.set("q", query);
      url.searchParams.set("format", "json");
      return {
        url: url.toString(),
        method: "GET",
        headers: {
          accept: "application/json",
          "user-agent": SEARCH_USER_AGENT,
        },
        body: null,
      };
    }
  }
}

export async function executeSearchRequest(input: {
  provider: SearchProvider;
  query: string;
  maxResults: number;
  searxngUrl: string | null;
  apiKey: string | null;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<SearchResultItem[]> {
  const request = buildSearchRequest({
    provider: input.provider,
    query: input.query,
    maxResults: input.maxResults,
    searxngUrl: input.searxngUrl,
    apiKey: input.apiKey,
  });
  let response: Response;
  try {
    response = await input.fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body !== null ? { body: request.body } : {}),
      signal: input.signal,
    });
  } catch (error) {
    throw new SearchProviderError(
      "SEARCH_REQUEST_FAILED",
      error instanceof Error ? error.message : String(error),
    );
  }
  if (!response.ok) {
    throw new SearchProviderError(
      "SEARCH_REQUEST_FAILED",
      `${input.provider} search failed with HTTP ${response.status}`,
    );
  }
  const text = await response.text();
  if (input.provider === "duckduckgo") {
    return parseDuckDuckGoHtml(text, input.maxResults);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new SearchProviderError(
      "SEARCH_INVALID_RESPONSE",
      `${input.provider} returned a non-JSON response`,
    );
  }
  return parseSearchJsonResults(input.provider, payload, input.maxResults);
}
