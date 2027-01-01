import type { BrowserDeepResearchParams } from "@muse/shared";
import type { AgentToolContext } from "../agent/tools.js";
import { createAbortError } from "../chat/run-model.js";
import type { LlmConversationMessage } from "../llm/gateway.js";
import { wrapUntrustedToolOutput } from "../sentinel/prompt-injection.js";
import {
  boundExcerpt,
  buildDeepResearchFallbackSummary,
  canonicalCandidateUrlKey,
  DEEP_RESEARCH_SYSTEM_PROMPT,
  DEFAULT_DEEP_RESEARCH_MAX_SOURCES,
  deriveResearchQueries,
  extractFetchedSourceFields,
  extractSearchCandidates,
  fenceResearchSourceBlock,
  MAX_DEEP_RESEARCH_MAX_SOURCES,
  MIN_DEEP_RESEARCH_MAX_SOURCES,
  type DeepResearchExecutionOutcome,
  type DeepResearchSourceItem,
  type SearchCandidate,
} from "./deep-research-helpers.js";
import {
  SentinelBlockedError,
  invokeSentinelGovernedTool,
  isAbortLike,
  runMeteredModelTurn,
  type BrowserResearchToolsDeps,
} from "./governed-tool-runner.js";

export type {
  DeepResearchExecutionOutcome,
  DeepResearchSourceItem,
} from "./deep-research-helpers.js";

export const BROWSER_DEEP_RESEARCH_ALLOWED_TOOLS = new Set<string>([
  "web_search",
  "web_fetch",
]);

export async function runDeepResearch(input: {
  deps: BrowserResearchToolsDeps;
  params: BrowserDeepResearchParams;
  context: AgentToolContext;
  now: () => Date;
}): Promise<{
  outcome: DeepResearchExecutionOutcome;
  inputTokens: number;
  outputTokens: number;
}> {
  const { deps, params, context, now } = input;
  const topic = params.topic.trim();
  const depth = params.depth ?? "standard";
  const maxSources = Math.min(
    Math.max(
      Math.trunc(params.maxSources ?? DEFAULT_DEEP_RESEARCH_MAX_SOURCES),
      MIN_DEEP_RESEARCH_MAX_SOURCES,
    ),
    MAX_DEEP_RESEARCH_MAX_SOURCES,
  );

  const queries = deriveResearchQueries(topic, depth, params.queries);
  const queriesRun: string[] = [];
  const candidates: SearchCandidate[] = [];
  const seenUrlKeys = new Set<string>();
  let promptInjectionDetected = false;

  for (let i = 0; i < queries.length; i += 1) {
    const query = queries[i]!;
    if (context.signal.aborted) {
      throw createAbortError();
    }
    const searchResult = await invokeSentinelGovernedTool({
      deps,
      allowedTools: BROWSER_DEEP_RESEARCH_ALLOWED_TOOLS,
      toolName: "web_search",
      rawParams: {
        query,
        maxResults: Math.min(10, Math.max(5, maxSources * 2)),
      },
      context,
      toolCallId: `${context.toolCallId}:search-${i}`,
      now,
    });
    queriesRun.push(query);
    promptInjectionDetected =
      promptInjectionDetected || searchResult.promptInjectionDetected;

    for (const candidate of extractSearchCandidates(
      searchResult.rawResult,
      deps.allowPrivateUrls,
    )) {
      const key = canonicalCandidateUrlKey(candidate.url);
      if (seenUrlKeys.has(key)) continue;
      seenUrlKeys.add(key);
      candidates.push(candidate);
    }
  }

  const sources: DeepResearchSourceItem[] = [];
  let lastSentinelError: SentinelBlockedError | null = null;
  for (let i = 0; i < candidates.length && sources.length < maxSources; i += 1) {
    const candidate = candidates[i]!;
    if (context.signal.aborted) {
      throw createAbortError();
    }
    try {
      const fetchResult = await invokeSentinelGovernedTool({
        deps,
        allowedTools: BROWSER_DEEP_RESEARCH_ALLOWED_TOOLS,
        toolName: "web_fetch",
        rawParams: { url: candidate.url },
        context,
        toolCallId: `${context.toolCallId}:fetch-${i}`,
        now,
      });
      const extracted = extractFetchedSourceFields(
        fetchResult.rawResult,
        fetchResult.output,
        candidate,
      );
      const injectionDetected = fetchResult.promptInjectionDetected;
      promptInjectionDetected = promptInjectionDetected || injectionDetected;
      const bounded = boundExcerpt(extracted.bodyText);
      const excerpt =
        injectionDetected && fetchResult.detection
          ? wrapUntrustedToolOutput({
              toolName: "web_fetch",
              content: bounded,
              detection: fetchResult.detection,
            })
          : bounded;
      sources.push({
        index: sources.length + 1,
        title: extracted.title,
        url: extracted.url,
        excerpt,
        fetchedVia: "web_fetch",
        injectionDetected,
      });
    } catch (error) {
      if (isAbortLike(error, context.signal)) {
        throw createAbortError();
      }
      if (error instanceof SentinelBlockedError) {
        // Fail-closed per URL: never bypass Sentinel; record block and skip.
        lastSentinelError = error;
        continue;
      }
      // Transient fetch/SSRF error on a single candidate: skip to next source.
    }
  }

  if (candidates.length > 0 && sources.length === 0 && lastSentinelError) {
    throw lastSentinelError;
  }

  const sourceBlocks =
    sources.length > 0
      ? sources.map(fenceResearchSourceBlock).join("\n\n")
      : "No web sources were successfully fetched.";

  const synthesisMessages: LlmConversationMessage[] = [
    { role: "system", content: DEEP_RESEARCH_SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        `Topic: ${topic}`,
        `Depth: ${depth}`,
        `Queries run: ${queriesRun.join(" | ")}`,
        "",
        "Fetched sources:",
        sourceBlocks,
        "",
        "Write a structured research brief citing sources with [1], [2], etc.",
      ].join("\n"),
    },
  ];

  const turn = await runMeteredModelTurn({
    deps,
    context,
    messages: synthesisMessages,
    tools: [],
    now,
  });

  const summary =
    turn.content.trim().length > 0
      ? turn.content.trim()
      : buildDeepResearchFallbackSummary(topic, sources);

  return {
    outcome: {
      ok: true,
      topic,
      depth,
      queriesRun,
      summary,
      sources,
      promptInjectionDetected,
    },
    inputTokens: turn.inputTokens,
    outputTokens: turn.outputTokens,
  };
}
