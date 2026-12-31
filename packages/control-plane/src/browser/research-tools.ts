import {
  browserBrowseParamsSchema,
  browserDeepResearchParamsSchema,
  MAX_BACKGROUND_SUBAGENT_LABEL_CHARS,
} from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { runAutonomousBrowse } from "./browser-browse-runner.js";
import { runDeepResearch } from "./deep-research-runner.js";
import {
  assertAllowedBrowseUrl,
  buildWorkerToolContext,
  parseToolParams,
  type BrowserResearchBackgroundRunnerContext,
  type BrowserResearchBackgroundRunnerResult,
  type BrowserResearchBackgroundSpawnInput,
  type BrowserResearchBackgroundSpawnResult,
  type BrowserResearchToolsDeps,
} from "./governed-tool-runner.js";

export type {
  BrowserResearchBackgroundRunnerContext,
  BrowserResearchBackgroundRunnerResult,
  BrowserResearchBackgroundSpawnInput,
  BrowserResearchBackgroundSpawnResult,
  BrowserResearchToolsDeps,
};

export const BROWSER_RESEARCH_TOOL_NAMES = {
  browse: "browser_browse",
  deepResearch: "browser_deep_research",
} as const;

export type BrowserResearchToolName =
  (typeof BROWSER_RESEARCH_TOOL_NAMES)[keyof typeof BROWSER_RESEARCH_TOOL_NAMES];

function clampLabel(raw: string, fallback: string): string {
  const trimmed = raw.trim() || fallback;
  return trimmed.slice(0, MAX_BACKGROUND_SUBAGENT_LABEL_CHARS);
}

export function createBrowserResearchTools(
  deps: BrowserResearchToolsDeps,
): AgentTool[] {
  const now = deps.clock ?? (() => new Date());

  const browserBrowseTool: AgentTool = {
    name: BROWSER_RESEARCH_TOOL_NAMES.browse,
    description:
      "Autonomously navigate and inspect an http/https webpage in the Sandbox browser using a bounded, Sentinel-governed browsing sub-agent loop (with optional multimodal screenshot vision and background execution).",
    paramsSchema: browserBrowseParamsSchema,
    buildAction(params): SentinelAction {
      const rawUrl =
        typeof params.url === "string" && params.url.trim().length > 0
          ? params.url.trim()
          : null;
      return {
        kind: "tool",
        target: "browser",
        method: BROWSER_RESEARCH_TOOL_NAMES.browse,
        path: rawUrl,
        params,
        access: "read",
      };
    },
    describeStep(params, result) {
      const url = typeof params.url === "string" ? params.url.trim() : "";
      if (result && typeof result === "object") {
        const record = result as Record<string, unknown>;
        if (record.background === true) {
          return url ? `后台浏览网页：${url}` : "后台浏览网页";
        }
        if (typeof record.title === "string" && record.title.trim()) {
          return `自主浏览网页：${record.title.trim()}`;
        }
      }
      return url ? `自主浏览网页：${url}` : "自主浏览网页";
    },
    async execute(rawParams, context) {
      const parsed = parseToolParams(browserBrowseParamsSchema, rawParams);
      const parsedUrl = await assertAllowedBrowseUrl(
        parsed.url,
        deps.allowPrivateUrls,
      );

      if (parsed.background === true && deps.spawnBackground) {
        const label = clampLabel(
          parsed.label ?? "",
          `Browse ${parsedUrl.hostname}`,
        );
        const task = `Browse ${parsedUrl.toString()} — ${parsed.goal}`;
        const spawned = deps.spawnBackground({
          threadId: context.threadId,
          parentRunId: context.runId,
          task,
          label,
          kind: "browse",
          runner: async (ctx) => {
            const { outcome, inputTokens, outputTokens } =
              await runAutonomousBrowse({
                deps,
                params: { ...parsed, background: false },
                parsedUrl,
                context: buildWorkerToolContext(ctx, context),
                now,
              });
            return {
              summary: outcome.summary,
              result: outcome,
              inputTokens,
              outputTokens,
            };
          },
        });
        return {
          background: true,
          subagentId: spawned.id,
          status: spawned.status,
          label: spawned.label,
          url: parsedUrl.toString(),
          goal: parsed.goal,
        };
      }

      const { outcome } = await runAutonomousBrowse({
        deps,
        params: parsed,
        parsedUrl,
        context,
        now,
        initialUrlPrevalidated: true,
      });
      return outcome;
    },
  };

  const browserDeepResearchTool: AgentTool = {
    name: BROWSER_RESEARCH_TOOL_NAMES.deepResearch,
    description:
      "Run multi-query Sentinel-governed web search, fetch and sanitize top unique sources with prompt-injection scanning, and synthesize a cited research brief (with optional background execution).",
    paramsSchema: browserDeepResearchParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "browser",
        method: BROWSER_RESEARCH_TOOL_NAMES.deepResearch,
        path: null,
        params,
        access: "read",
      };
    },
    describeStep(params, result) {
      const topic = typeof params.topic === "string" ? params.topic.trim() : "";
      if (result && typeof result === "object") {
        const record = result as Record<string, unknown>;
        if (record.background === true) {
          return topic ? `后台深度研究：${topic}` : "后台深度研究";
        }
        if (Array.isArray(record.sources)) {
          return topic
            ? `深度研究（${record.sources.length} 个来源）：${topic}`
            : `深度研究（${record.sources.length} 个来源）`;
        }
      }
      return topic ? `深度研究：${topic}` : "深度研究";
    },
    async execute(rawParams, context) {
      const parsed = parseToolParams(
        browserDeepResearchParamsSchema,
        rawParams,
      );
      const topic = parsed.topic.trim();

      if (parsed.background === true && deps.spawnBackground) {
        const label = clampLabel(parsed.label ?? "", `Research: ${topic}`);
        const task = `Deep research on: ${topic}`;
        const spawned = deps.spawnBackground({
          threadId: context.threadId,
          parentRunId: context.runId,
          task,
          label,
          kind: "deep_research",
          runner: async (ctx) => {
            const { outcome, inputTokens, outputTokens } =
              await runDeepResearch({
                deps,
                params: { ...parsed, background: false },
                context: buildWorkerToolContext(ctx, context),
                now,
              });
            return {
              summary: outcome.summary,
              result: outcome,
              inputTokens,
              outputTokens,
            };
          },
        });
        return {
          background: true,
          subagentId: spawned.id,
          status: spawned.status,
          label: spawned.label,
          topic,
        };
      }

      const { outcome } = await runDeepResearch({
        deps,
        params: parsed,
        context,
        now,
      });
      return outcome;
    },
  };

  return [browserBrowseTool, browserDeepResearchTool];
}
