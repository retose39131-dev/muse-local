import type { SearchProvider } from "@muse/shared";
import { decodeHtmlEntities } from "./html.js";

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchRequestConfig {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body: string | null;
}

export class SearchProviderError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SearchProviderError";
    this.code = code;
  }
}

export const SEARCH_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function stripHtmlTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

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

function decodeDuckDuckGoHref(rawHref: string): string {
  const href = decodeHtmlEntities(rawHref);
  try {
    const parsed = href.startsWith("//")
      ? new URL(`https:${href}`)
      : new URL(href, "https://duckduckgo.com");
    const redirect = parsed.searchParams.get("uddg");
    if (redirect) {
      try {
        return decodeURIComponent(redirect);
      } catch {
        return redirect;
      }
    }
    return parsed.toString();
  } catch {
    return href;
  }
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*["']([^"']*)["']/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    attrs[(match[1] ?? "").toLowerCase()] = decodeHtmlEntities(match[2] ?? "");
  }
  return attrs;
}

export function parseDuckDuckGoHtml(
  html: string,
  maxResults: number,
): SearchResultItem[] {
  const links: Array<{ url: string; title: string; index: number }> = [];
  const snippets: Array<{ text: string; index: number }> = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  const snippetDivPattern =
    /<div\b([^>]*)>([\s\S]*?)<\/div>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html)) !== null) {
    const attrs = parseAttributes(match[1] ?? "");
    const classes = (attrs.class ?? "").split(/\s+/);
    if (classes.includes("result__a") && attrs.href) {
      const url = decodeDuckDuckGoHref(attrs.href);
      const title = stripHtmlTags(match[2] ?? "");
      if (url && title) links.push({ url, title, index: match.index });
    } else if (classes.includes("result__snippet")) {
      snippets.push({
        text: stripHtmlTags(match[2] ?? ""),
        index: match.index,
      });
    }
  }
  while ((match = snippetDivPattern.exec(html)) !== null) {
    const attrs = parseAttributes(match[1] ?? "");
    const classes = (attrs.class ?? "").split(/\s+/);
    if (!classes.includes("result__snippet")) continue;
    snippets.push({
      text: stripHtmlTags(match[2] ?? ""),
      index: match.index,
    });
  }
  snippets.sort((a, b) => a.index - b.index);
  const results: SearchResultItem[] = [];
  for (const link of links) {
    const nextLinkIndex =
      links.find((candidate) => candidate.index > link.index)?.index ??
      Number.POSITIVE_INFINITY;
    const snippet =
      snippets.find(
        (candidate) =>
          candidate.index > link.index && candidate.index < nextLinkIndex,
      )?.text ?? "";
    results.push({ title: link.title, url: link.url, snippet });
    if (results.length >= maxResults) break;
  }
  return results;
}

function parseJsonResults(
  provider: string,
  payload: unknown,
  maxResults: number,
): SearchResultItem[] {
  if (!payload || typeof payload !== "object") {
    throw new SearchProviderError(
      "SEARCH_INVALID_RESPONSE",
      `${provider} returned an invalid JSON response`,
    );
  }
  const record = payload as Record<string, unknown>;
  let rawList: unknown = [];
  if (provider === "brave") {
    const web = record.web;
    rawList =
      web && typeof web === "object"
        ? ((web as Record<string, unknown>).results as unknown) ?? []
        : [];
  } else {
    rawList = record.results ?? [];
  }
  const list: unknown[] = Array.isArray(rawList) ? rawList : [];
  const results: SearchResultItem[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    if (!title || !url) continue;
    const snippetRaw =
      entry.content ?? entry.snippet ?? entry.description ?? "";
    results.push({
      title,
      url,
      snippet: typeof snippetRaw === "string" ? snippetRaw.trim() : "",
    });
    if (results.length >= maxResults) break;
  }
  return results;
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
  return parseJsonResults(input.provider, payload, input.maxResults);
}
