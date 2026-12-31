import { decodeHtmlEntities } from "./html.js";

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export class SearchProviderError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SearchProviderError";
    this.code = code;
  }
}

function stripHtmlTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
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
  const snippetDivPattern = /<div\b([^>]*)>([\s\S]*?)<\/div>/gi;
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

export function parseSearchJsonResults(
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
