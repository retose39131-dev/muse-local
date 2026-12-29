import { z } from "zod";
import { SEARCH_PROVIDERS } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import type { SearchSettingsService } from "./search-settings.js";
import { summaryFromResult } from "../agent/tool-utils.js";
import {
  fetchSanitizedWebPage,
  formatWebToolError,
} from "./web-fetch-client.js";

export const WEB_TOOL_NAMES = {
  search: "web_search",
  fetch: "web_fetch",
} as const;

function parseMaxResults(params: Record<string, unknown>): number {
  const raw =
    typeof params.maxResults === "number"
      ? params.maxResults
      : typeof params.limit === "number"
        ? params.limit
        : 5;
  return Math.min(Math.max(Math.trunc(raw), 1), 10);
}

function fetchImplementation(options: {
  fetchImpl?: typeof fetch;
}): typeof fetch {
  if (options.fetchImpl) return options.fetchImpl;
  return (input, init) => globalThis.fetch(input, init);
}

export function createWebAgentTools(options: {
  searchSettings: SearchSettingsService;
  sentinel: SentinelService;
  fetchImpl?: typeof fetch;
}): AgentTool[] {
  const fetchFn = fetchImplementation(options);

  const webSearch: AgentTool = {
    name: WEB_TOOL_NAMES.search,
    description:
      "Search the public web through Sentinel-governed egress. Defaults to keyless DuckDuckGo HTML search; optional Tavily, Brave or self-hosted SearXNG providers are configured in Search settings. Returns title, URL and snippet for each result.",
    paramsSchema: z.object({
      query: z.string().trim().min(1).max(2_000),
      maxResults: z.number().int().min(1).max(10).optional(),
      limit: z.number().int().min(1).max(10).optional(),
      provider: z.enum(SEARCH_PROVIDERS).optional(),
    }),
    buildAction(params): SentinelAction {
      const query = typeof params.query === "string" ? params.query : "";
      const provider =
        typeof params.provider === "string" &&
        (SEARCH_PROVIDERS as readonly string[]).includes(params.provider)
          ? (params.provider as (typeof SEARCH_PROVIDERS)[number])
          : undefined;
      let host = "search.invalid";
      let method: "GET" | "POST" = "GET";
      let path: string | null = null;
      try {
        const preview = options.searchSettings.previewAction(query, {
          ...(provider ? { provider } : {}),
          maxResults: parseMaxResults(params),
        });
        host = preview.host;
        method = preview.method;
        path = preview.path;
      } catch {
        // Surface configuration problems from execute() as a normal tool error
        // instead of throwing during pipeline construction.
      }
      return {
        kind: "http",
        target: host,
        method,
        path,
        params: {
          query,
          provider,
          maxResults: parseMaxResults(params),
          operation: "web_search",
        },
        access: "read",
      };
    },
    describeStep(params, result) {
      const query = typeof params.query === "string" ? params.query : "";
      if (result && typeof result === "object") {
        const count = (result as Record<string, unknown>).count;
        if (typeof count === "number") {
          return summaryFromResult(
            result,
            `找到 ${count} 个网页结果：${query}`,
          );
        }
      }
      return query ? `搜索网页：“${query}”` : "搜索网页";
    },
    async execute(params, context) {
      const query = typeof params.query === "string" ? params.query.trim() : "";
      if (!query) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: query is required");
      }
      const maxResults = parseMaxResults(params);
      const provider =
        typeof params.provider === "string" &&
        (SEARCH_PROVIDERS as readonly string[]).includes(params.provider)
          ? (params.provider as (typeof SEARCH_PROVIDERS)[number])
          : undefined;
      try {
        const { provider: usedProvider, results } =
          await options.searchSettings.search(query, {
            ...(provider ? { provider } : {}),
            maxResults,
            signal: context.signal,
          });
        const titles = results
          .slice(0, 3)
          .map((item) => item.title)
          .join("、");
        const summary =
          results.length > 0
            ? `找到 ${results.length} 个网页结果：${titles}`
            : "找到 0 个网页结果";
        return {
          query,
          provider: usedProvider,
          count: results.length,
          results,
          summary,
        };
      } catch (error) {
        throw new ToolExecutionError(formatWebToolError(error));
      }
    },
  };

  const webFetch: AgentTool = {
    name: WEB_TOOL_NAMES.fetch,
    description:
      "Fetch a public http/https web page through Sentinel-governed egress (private/loopback/metadata addresses are blocked via SSRF protection) and extract its title and clean Markdown body.",
    paramsSchema: z.object({
      url: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .refine((value) => {
          try {
            const parsed = new URL(value);
            return parsed.protocol === "http:" || parsed.protocol === "https:";
          } catch {
            return false;
          }
        }, "URL must be a valid http or https URL"),
    }),
    buildAction(params): SentinelAction {
      const rawUrl = typeof params.url === "string" ? params.url : "";
      let host = "";
      let path: string | null = null;
      try {
        const parsed = new URL(rawUrl);
        host = parsed.hostname;
        path = `${parsed.pathname}${parsed.search}`;
      } catch {
        host = "invalid-url";
      }
      return {
        kind: "http",
        target: host || "invalid-url",
        method: "GET",
        path,
        params: { url: rawUrl, operation: "web_fetch" },
        access: "read",
      };
    },
    describeStep(params, result) {
      if (result && typeof result === "object") {
        const title = (result as Record<string, unknown>).title;
        const url = (result as Record<string, unknown>).url;
        if (typeof title === "string" && title.trim()) {
          return `读取网页：${title.trim()}`;
        }
        if (typeof url === "string" && url.trim()) {
          return `读取网页：${url.trim()}`;
        }
      }
      const url = typeof params.url === "string" ? params.url : "";
      return url ? `读取网页：${url}` : "读取网页";
    },
    async execute(params, context) {
      const rawUrl = typeof params.url === "string" ? params.url : "";
      return fetchSanitizedWebPage({
        url: rawUrl,
        sentinel: options.sentinel,
        fetchFn,
        context,
        toolName: WEB_TOOL_NAMES.fetch,
      });
    },
  };

  return [webSearch, webFetch];
}
