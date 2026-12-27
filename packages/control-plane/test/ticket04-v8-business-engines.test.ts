import { describe, expect, it } from "vitest";
import type { PolicyDto } from "@muse/shared";
import {
  formatUsdMicros,
  isUsageRole,
  normalizeTotals,
  toMicros,
  toRecordDto,
  toTotalsDto,
  toUsd,
  utcDayEnd,
  utcDayKey,
  utcDayStart,
  utcMonthEnd,
  utcMonthKey,
  utcMonthStart,
} from "../src/usage/usage-window.js";
import {
  evaluateBudgetLimits,
  mergeBudgetLimits,
  resolveRelaxedOverride,
  type BudgetLimits,
} from "../src/usage/usage-budget.js";
import {
  buildFtsRankMap,
  cosineSimilarity,
  parseEmbedding,
  rankHybridCandidates,
  resolveEmbeddingSpec,
  scoreHybridMemory,
} from "../src/memory/memory-embedding.js";
import {
  buildDistillationMessages,
  classifyMemoryCandidate,
  findMergeTarget,
  normalizeMemoryContent,
  parseDistilledCandidates,
  stripCodeFence,
} from "../src/memory/memory-distiller.js";
import {
  exportMemoriesMarkdown,
  importMemoriesMarkdown,
  type MemoryMarkdownEntry,
} from "../src/memory/memory-markdown.js";
import {
  computeNextRunAt,
  isPauseReason,
  normalizePauseReason,
  normalizeScheduleType,
  parseRunAt,
  resolveRoutineTimezone,
  toRoutineDto,
  validateTimezone,
} from "../src/routines/routine-schedule.js";
import {
  McpPolicyIndex,
  buildServerDto,
  buildToolDto,
  parseAnnotations,
  parseInputSchema,
  parseRecord,
  parseStringArray,
  policyConnectorFor,
  readMcpSecretRecord,
  sanitizeSecretRecord,
  slugify,
  toServerStatus,
  toTransportKind,
  writeMcpSecretRecord,
  type McpServerRow,
  type McpToolRow,
} from "../src/connectors/mcp/mcp-store.js";

function baseLimits(overrides: Partial<BudgetLimits> = {}): BudgetLimits {
  return {
    maxStepsPerRun: 3,
    maxCostPerRunMicros: 5_000_000,
    dailyBudgetMicros: 10_000_000,
    monthlyBudgetMicros: 100_000_000,
    ...overrides,
  };
}

describe("Ticket 04 v8 usage-window module", () => {
  it("converts USD and micro-USD without floating-point drift", () => {
    expect(toMicros(12.5)).toBe(12_500_000);
    expect(toMicros(0.000001)).toBe(1);
    expect(toUsd(1_500_000)).toBe(1.5);
    expect(formatUsdMicros(12_345_678)).toBe("$12.345678");
    expect(formatUsdMicros(0)).toBe("$0.000000");
    expect(isUsageRole("reasoning")).toBe(true);
    expect(isUsageRole("embedding")).toBe(true);
    expect(isUsageRole("custom")).toBe(false);
  });

  it("computes UTC day, month boundaries and keys", () => {
    const instant = new Date("2026-03-15T23:30:45.123Z");
    expect(new Date(utcDayStart(instant)).toISOString()).toBe(
      "2026-03-15T00:00:00.000Z",
    );
    expect(new Date(utcDayEnd(instant)).toISOString()).toBe(
      "2026-03-16T00:00:00.000Z",
    );
    expect(new Date(utcMonthStart(instant)).toISOString()).toBe(
      "2026-03-01T00:00:00.000Z",
    );
    expect(new Date(utcMonthEnd(instant)).toISOString()).toBe(
      "2026-04-01T00:00:00.000Z",
    );
    expect(utcDayKey(instant)).toBe("2026-03-15");
    expect(utcMonthKey(instant)).toBe("2026-03");
  });

  it("normalizes aggregate rows and maps usage records to DTOs", () => {
    expect(
      normalizeTotals({
        inputTokens: "120",
        outputTokens: 30,
        costMicros: "1500000",
        calls: null,
      }),
    ).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      costMicros: 1_500_000,
      calls: 0,
    });
    expect(normalizeTotals(undefined)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      costMicros: 0,
      calls: 0,
    });
    expect(
      toTotalsDto({
        inputTokens: 120,
        outputTokens: 30,
        costMicros: 1_500_000,
        calls: 2,
      }),
    ).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      costUsd: 1.5,
      calls: 2,
    });
    expect(
      toRecordDto({
        id: 7,
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        role: "reasoning",
        threadId: "thread-1",
        runId: "run-1",
        routineId: null,
        inputTokens: 1_000,
        outputTokens: 250,
        costMicros: 2_250_000,
        createdAt: Date.UTC(2026, 2, 15, 10, 0, 0),
      }),
    ).toEqual({
      id: 7,
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      role: "reasoning",
      threadId: "thread-1",
      runId: "run-1",
      routineId: null,
      inputTokens: 1_000,
      outputTokens: 250,
      costUsd: 2.25,
      createdAt: "2026-03-15T10:00:00.000Z",
    });
    expect(
      toRecordDto({
        id: 8,
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        role: "legacy-role",
        threadId: null,
        runId: null,
        routineId: null,
        inputTokens: 0,
        outputTokens: 0,
        costMicros: 0,
        createdAt: 0,
      }).role,
    ).toBe("reasoning");
  });
});

describe("Ticket 04 v8 usage-budget module", () => {
  it("evaluates limits with step, run-cost, daily then monthly precedence", () => {
    const limits = baseLimits();
    const under = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 1_000_000,
      dailySpendMicros: 2_000_000,
      monthlySpendMicros: 3_000_000,
    });
    expect(under).toMatchObject({
      steps: { current: 1, limit: 3, exceeded: false },
      runCost: { current: 1_000_000, limit: 5_000_000, exceeded: false },
      daily: { current: 2_000_000, limit: 10_000_000, exceeded: false },
      monthly: { current: 3_000_000, limit: 100_000_000, exceeded: false },
      exceeded: false,
      kind: null,
      message: null,
    });

    const stepsExceeded = evaluateBudgetLimits(limits, {
      steps: 3,
      runCostMicros: 6_000_000,
      dailySpendMicros: 11_000_000,
      monthlySpendMicros: 101_000_000,
    });
    expect(stepsExceeded.kind).toBe("max_steps");
    expect(stepsExceeded.message).toBe(
      "Per-Run step limit reached (3/3 reasoning steps). Temporarily raise the limit to continue.",
    );

    const runCostExceeded = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 5_500_000,
      dailySpendMicros: 11_000_000,
      monthlySpendMicros: 101_000_000,
    });
    expect(runCostExceeded.kind).toBe("max_cost_run");
    expect(runCostExceeded.message).toBe(
      "Per-Run cost limit reached ($5.500000 of $5.000000). Temporarily raise the limit to continue.",
    );

    const dailyExceeded = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 1_000_000,
      dailySpendMicros: 10_000_000,
      monthlySpendMicros: 101_000_000,
    });
    expect(dailyExceeded.kind).toBe("daily_budget");
    expect(dailyExceeded.message).toBe(
      "Daily budget limit reached ($10.000000 of $10.000000). Temporarily raise the limit to continue.",
    );

    const monthlyExceeded = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 1_000_000,
      dailySpendMicros: 2_000_000,
      monthlySpendMicros: 100_000_001,
    });
    expect(monthlyExceeded.kind).toBe("monthly_budget");
    expect(monthlyExceeded.message).toBe(
      "Monthly budget limit reached ($100.000001 of $100.000000). Temporarily raise the limit to continue.",
    );
  });

  it("merges per-Run overrides over base limits", () => {
    const base = baseLimits();
    expect(mergeBudgetLimits(base, undefined)).toEqual(base);
    expect(
      mergeBudgetLimits(base, {
        maxSteps: 9,
        maxCostMicros: null,
        dailyBudgetMicros: 25_000_000,
        monthlyBudgetMicros: null,
      }),
    ).toEqual({
      maxStepsPerRun: 9,
      maxCostPerRunMicros: 5_000_000,
      dailyBudgetMicros: 25_000_000,
      monthlyBudgetMicros: 100_000_000,
    });
  });

  it("raises only exceeded limits or applies explicit relaxation overrides", () => {
    const limits = baseLimits();
    const evaluation = evaluateBudgetLimits(limits, {
      steps: 3,
      runCostMicros: 6_000_000,
      dailySpendMicros: 20_000_000,
      monthlySpendMicros: 120_000_000,
    });

    expect(resolveRelaxedOverride(undefined, evaluation, {})).toEqual({
      maxSteps: 6,
      maxCostMicros: 12_000_000,
      dailyBudgetMicros: 40_000_000,
      monthlyBudgetMicros: 240_000_000,
    });

    expect(
      resolveRelaxedOverride(
        {
          maxSteps: 7,
          maxCostMicros: null,
          dailyBudgetMicros: 15_000_000,
          monthlyBudgetMicros: 150_000_000,
        },
        evaluateBudgetLimits(baseLimits({ maxStepsPerRun: 7 }), {
          steps: 1,
          runCostMicros: 1_000_000,
          dailySpendMicros: 1_000_000,
          monthlySpendMicros: 1_000_000,
        }),
        {},
      ),
    ).toEqual({
      maxSteps: 7,
      maxCostMicros: null,
      dailyBudgetMicros: 15_000_000,
      monthlyBudgetMicros: 150_000_000,
    });

    expect(
      resolveRelaxedOverride(undefined, evaluation, {
        maxSteps: 10,
        maxCostPerRunUsd: 9.5,
        dailyBudgetUsd: 50,
        monthlyBudgetUsd: 500,
      }),
    ).toEqual({
      maxSteps: 10,
      maxCostMicros: 9_500_000,
      dailyBudgetMicros: 50_000_000,
      monthlyBudgetMicros: 500_000_000,
    });
  });
});

describe("Ticket 04 v8 memory-embedding module", () => {
  it("parses stored vectors and computes cosine similarity safely", () => {
    expect(parseEmbedding("[1,2.5,-3]")).toEqual([1, 2.5, -3]);
    expect(parseEmbedding(null)).toBeNull();
    expect(parseEmbedding("not json")).toBeNull();
    expect(parseEmbedding("[]")).toBeNull();
    expect(parseEmbedding("[1,\"x\"]")).toBeNull();
    expect(parseEmbedding("[1,null]")).toBeNull();

    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([3, 4], [6, 8])).toBe(1);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBe(-1);
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it("resolves embedding specs and ranks hybrid FTS plus vector candidates", () => {
    expect(
      resolveEmbeddingSpec(
        { embeddingProvider: null, embeddingModel: "text-embedding-3-small" },
        { providerExists: () => true, hasProviderKey: () => true },
      ),
    ).toBeNull();
    expect(
      resolveEmbeddingSpec(
        { embeddingProvider: "openai", embeddingModel: "text-embedding-3-small" },
        { providerExists: () => false, hasProviderKey: () => true },
      ),
    ).toBeNull();
    expect(
      resolveEmbeddingSpec(
        { embeddingProvider: "openai", embeddingModel: "text-embedding-3-small" },
        { providerExists: () => true, hasProviderKey: () => false },
      ),
    ).toBeNull();
    expect(
      resolveEmbeddingSpec(
        { embeddingProvider: "openai", embeddingModel: "text-embedding-3-small" },
        { providerExists: () => true, hasProviderKey: () => true },
      ),
    ).toEqual({
      provider: "openai",
      model: "text-embedding-3-small",
      key: "openai:text-embedding-3-small",
    });

    expect([...buildFtsRankMap([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])]).toEqual([
      [1, 1],
      [2, 0.875],
      [3, 0.75],
      [4, 0.625],
    ]);
    expect(buildFtsRankMap([]).size).toBe(0);

    expect(scoreHybridMemory(0.8, 0.5)).toBeCloseTo(0.635, 10);
    expect(scoreHybridMemory(1, undefined)).toBeCloseTo(0.45, 10);
    expect(scoreHybridMemory(0.5, -0.4)).toBeCloseTo(0.225, 10);
    expect(scoreHybridMemory(undefined, 0.2)).toBe(0.2);
    expect(scoreHybridMemory(undefined, 0.05)).toBeNull();
    expect(scoreHybridMemory(undefined, undefined)).toBeNull();

    const ranked = rankHybridCandidates(
      [
        { item: "low", id: 2, updatedAt: 10, ftsRank: undefined, similarity: 0.2 },
        { item: "vector-only-filtered", id: 4, updatedAt: 30, ftsRank: undefined, similarity: 0.05 },
        { item: "fts-only", id: 3, updatedAt: 15, ftsRank: 1, similarity: undefined },
        { item: "hybrid", id: 1, updatedAt: 20, ftsRank: 0.8, similarity: 0.5 },
      ],
      2,
    );
    expect(ranked.map((entry) => entry.item)).toEqual(["hybrid", "fts-only"]);
    expect(ranked[0]?.score).toBeCloseTo(0.635, 10);
    expect(ranked[1]?.score).toBeCloseTo(0.45, 10);
  });
});

describe("Ticket 04 v8 memory-distiller module", () => {
  it("parses fenced JSON arrays and memory objects while filtering invalid entries", () => {
    expect(stripCodeFence("```json\n[{}]\n```")).toBe("[{}]");
    expect(stripCodeFence("  plain text  ")).toBe("plain text");

    expect(
      parseDistilledCandidates(
        '```json\n[{"content":"Prefers oat milk","category":"preference"},{"content":"","category":"fact"},{"content":"Lives in Shanghai","category":"unknown"}]\n```',
      ),
    ).toEqual([
      { content: "Prefers oat milk", category: "preference" },
      { content: "Lives in Shanghai", category: "fact" },
    ]);
    expect(
      parseDistilledCandidates(
        'Here are candidates: {"memories":[{"content":"  Uses pnpm  ","category":"rule"}]}',
      ),
    ).toEqual([{ content: "Uses pnpm", category: "rule" }]);
    expect(
      parseDistilledCandidates('prefix [{"content":"Only fact","category":"fact"}] suffix'),
    ).toEqual([{ content: "Only fact", category: "fact" }]);
    expect(parseDistilledCandidates("not json at all")).toEqual([]);
    expect(parseDistilledCandidates("")).toEqual([]);
    expect(parseDistilledCandidates('{"memories":[{"content":1}]}')).toEqual([]);
  });

  it("deduplicates and merges candidates against existing memories", () => {
    expect(normalizeMemoryContent("  Prefers Oat Milk!! ")).toBe(
      "prefers oat milk",
    );
    expect(
      classifyMemoryCandidate(
        [{ content: "prefers oat milk", category: "preference" }],
        { content: "Prefers oat milk.", category: "preference" },
      ),
    ).toEqual({ kind: "skip" });
    expect(
      classifyMemoryCandidate(
        [{ content: "Prefers oat milk", category: "preference" }],
        { content: "Prefers oat milk very much", category: "preference" },
      ),
    ).toEqual({
      kind: "merge",
      content: "Prefers oat milk very much",
      category: "preference",
    });
    expect(
      classifyMemoryCandidate(
        [{ content: "Prefers oat milk", category: "preference" }],
        { content: "Owns a kayak", category: "fact" },
      ),
    ).toEqual({ kind: "create" });
    expect(
      findMergeTarget(
        [
          { id: 1, content: "Prefers oat milk", category: "preference" },
          { id: 2, content: "Lives in Shanghai", category: "fact" },
        ],
        { content: "Lives in Shanghai and works remotely", category: "fact" },
      )?.id,
    ).toBe(2);
    expect(
      findMergeTarget(
        [{ id: 1, content: "Prefers oat milk", category: "preference" }],
        { content: "Owns a kayak", category: "fact" },
      ),
    ).toBeUndefined();
  });

  it("builds the distillation prompt with transcript and existing memories", () => {
    const messages = buildDistillationMessages("Owner: Remember kayak trips.", [
      { content: "Lives in Shanghai", category: "fact" },
    ]);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toContain("Owner: Remember kayak trips.");
    expect(messages[1]?.content).toContain("Lives in Shanghai");
  });
});

describe("Ticket 04 v8 memory-markdown module", () => {
  const entries: MemoryMarkdownEntry[] = [
    {
      content: "Prefers oat milk",
      category: "preference",
      pinned: true,
      sourceThreadId: "thread-1",
      sourceRunId: "run-2",
      createdAt: "2026-03-15T10:00:00.000Z",
      updatedAt: "2026-03-16T11:30:00.000Z",
    },
    {
      content: "Line one\nLine two",
      category: "fact",
      pinned: false,
      sourceThreadId: null,
      sourceRunId: null,
      createdAt: "2026-03-10T08:00:00.000Z",
      updatedAt: "2026-03-10T08:00:00.000Z",
    },
  ];

  it("round-trips entries through lossless Markdown export and import", () => {
    const markdown = exportMemoriesMarkdown(entries);
    expect(markdown).toContain("# Muse Memory");
    expect(markdown).toContain("<!-- muse-memory:start -->");
    expect(importMemoriesMarkdown(markdown, Date.UTC(2026, 0, 1))).toEqual(
      entries,
    );
    expect(exportMemoriesMarkdown([])).toBe(
      "# Muse Memory\n\n_No memories stored._\n",
    );
  });

  it("falls back on unknown categories and missing timestamps", () => {
    const markdown = [
      "# Muse Memory",
      "",
      "<!-- muse-memory:start -->",
      "category: unknown",
      "pinned: true",
      "sourceThreadId:",
      "sourceRunId: run-9",
      "createdAt: not-a-date",
      "updatedAt: 2026-03-20T00:00:00.000Z",
      "",
      "Imported fact",
      "<!-- muse-memory:end -->",
    ].join("\n");
    expect(importMemoriesMarkdown(markdown, Date.UTC(2026, 2, 1))).toEqual([
      {
        content: "Imported fact",
        category: "fact",
        pinned: true,
        sourceThreadId: null,
        sourceRunId: "run-9",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-20T00:00:00.000Z",
      },
    ]);
  });
});

describe("Ticket 04 v8 routine-schedule module", () => {
  it("normalizes schedule types, pause reasons and Owner timezone fallback", () => {
    expect(normalizeScheduleType("once")).toBe("once");
    expect(normalizeScheduleType("cron")).toBe("cron");
    expect(normalizeScheduleType("unexpected")).toBe("cron");
    expect(normalizeScheduleType(null)).toBe("cron");

    expect(isPauseReason("owner")).toBe(true);
    expect(isPauseReason("consecutive_failures")).toBe(true);
    expect(isPauseReason("budget_limit")).toBe(true);
    expect(isPauseReason(null)).toBe(false);
    expect(isPauseReason("bogus")).toBe(false);
    expect(normalizePauseReason(undefined)).toBeUndefined();
    expect(normalizePauseReason("budget_limit")).toBe("budget_limit");
    expect(normalizePauseReason("bogus")).toBeUndefined();

    expect(resolveRoutineTimezone("UTC", "Asia/Tokyo")).toBe("UTC");
    expect(resolveRoutineTimezone(null, "Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(resolveRoutineTimezone(null, null)).toBe("Asia/Shanghai");
  });

  it("parses explicit and timezone-local runAt timestamps and validates timezones", () => {
    expect(
      new Date(parseRunAt("2026-03-15T09:30:00+08:00", "UTC")).toISOString(),
    ).toBe("2026-03-15T01:30:00.000Z");
    expect(
      new Date(parseRunAt("2026-03-15T09:30:00Z", "America/New_York")).toISOString(),
    ).toBe("2026-03-15T09:30:00.000Z");
    expect(
      new Date(parseRunAt("2026-03-15T09:30:00", "America/New_York")).toISOString(),
    ).toBe("2026-03-15T13:30:00.000Z");

    expect(() => parseRunAt("   ", "UTC")).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );
    expect(() => parseRunAt("2026-02-30T09:00:00", "UTC")).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );
    expect(() => parseRunAt("not-a-timestamp", "UTC")).toThrowError(
      expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
    );

    expect(() => validateTimezone(null)).not.toThrow();
    expect(() => validateTimezone("Asia/Shanghai")).not.toThrow();
    expect(() => validateTimezone("Mars/Phobos")).toThrowError(
      expect.objectContaining({
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Invalid IANA timezone: Mars/Phobos",
      }),
    );
  });

  it("computes next Cron occurrences in the Routine timezone and rejects invalid expressions", () => {
    expect(
      new Date(
        computeNextRunAt("30 8 * * *", new Date("2026-03-15T08:00:00.000Z"), "UTC"),
      ).toISOString(),
    ).toBe("2026-03-15T08:30:00.000Z");
    expect(
      new Date(
        computeNextRunAt("@daily", new Date("2026-03-15T20:00:00.000Z"), "UTC"),
      ).toISOString(),
    ).toBe("2026-03-16T00:00:00.000Z");
    expect(
      new Date(
        computeNextRunAt(
          "0 9 * * *",
          new Date("2026-03-15T10:00:00.000Z"),
          "America/New_York",
        ),
      ).toISOString(),
    ).toBe("2026-03-15T13:00:00.000Z");

    expect(() =>
      computeNextRunAt("not a cron", new Date(), "UTC"),
    ).toThrowError(
      expect.objectContaining({ status: 400, code: "INVALID_CRON" }),
    );
    expect(() =>
      computeNextRunAt("0 0 31 2 *", new Date("2026-01-01T00:00:00.000Z"), "UTC"),
    ).toThrowError(
      expect.objectContaining({
        status: 400,
        code: "INVALID_CRON",
        message: "Cron expression never matches a calendar date",
      }),
    );
  });

  it("maps Routine rows to DTOs with safe defaults", () => {
    const row = {
      id: "routine-1",
      name: "Morning brief",
      scheduleType: "unexpected",
      cronExpression: "  ",
      runAt: null,
      timezone: null,
      instruction: "Summarize the day",
      threadId: "main",
      enabled: true,
      consecutiveFailures: 2,
      failureThreshold: 3,
      pausedReason: "bogus",
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt: Date.UTC(2026, 2, 16, 1, 0, 0),
      completedAt: null,
      createdAt: Date.UTC(2026, 2, 15, 0, 0, 0),
      updatedAt: Date.UTC(2026, 2, 15, 1, 0, 0),
    };
    expect(toRoutineDto(row)).toMatchObject({
      id: "routine-1",
      scheduleType: "cron",
      cronExpression: null,
      runAt: null,
      pausedReason: null,
      nextRunAt: "2026-03-16T01:00:00.000Z",
      createdAt: "2026-03-15T00:00:00.000Z",
      updatedAt: "2026-03-15T01:00:00.000Z",
    });
    expect(
      toRoutineDto({
        ...row,
        scheduleType: "once",
        cronExpression: " 0 9 * * * ",
        runAt: Date.UTC(2026, 2, 16, 2, 0, 0),
        pausedReason: "owner",
      }),
    ).toMatchObject({
      scheduleType: "once",
      cronExpression: "0 9 * * *",
      runAt: "2026-03-16T02:00:00.000Z",
      pausedReason: "owner",
    });
  });
});

function policyFixture(overrides: Partial<PolicyDto> = {}): PolicyDto {
  return {
    id: "policy-1",
    name: "Policy",
    effect: "allow",
    target: null,
    connector: null,
    action: null,
    host: null,
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function mcpServerFixture(overrides: Partial<McpServerRow> = {}): McpServerRow {
  return {
    id: "srv-1",
    name: "Local Notes",
    transport: "stdio",
    url: null,
    command: "node",
    args: '["server.js","--flag"]',
    headerNames: "[]",
    envNames: '["MCP_TOKEN"]',
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: "notes",
    serverVersion: "1.2.3",
    protocolVersion: "2025-03-26",
    restartCount: 2,
    createdAt: Date.UTC(2026, 2, 15, 0, 0, 0),
    updatedAt: Date.UTC(2026, 2, 16, 1, 0, 0),
    ...overrides,
  };
}

function mcpToolFixture(overrides: Partial<McpToolRow> = {}): McpToolRow {
  return {
    id: "tool-1",
    serverId: "srv-1",
    name: "Save_Note",
    agentToolName: "mcp_local_notes_save_note",
    description: "Save a note",
    inputSchema: '{"type":"object","properties":{"text":{"type":"string"}}}',
    annotations: '{"readOnlyHint":false}',
    readOnly: false,
    defaultEffect: "ask",
    policyId: "policy-explicit",
    discoveredAt: Date.UTC(2026, 2, 15, 0, 0, 0),
    updatedAt: Date.UTC(2026, 2, 16, 1, 0, 0),
    ...overrides,
  };
}

describe("Ticket 04 v8 mcp-store module", () => {
  it("sanitizes secret records and parses stored JSON metadata defensively", () => {
    expect(
      sanitizeSecretRecord({
        " Authorization ": "Bearer x",
        "   ": "dropped",
        "X-Key": " spaced ",
      }),
    ).toEqual({ Authorization: "Bearer x", "X-Key": " spaced " });
    expect(sanitizeSecretRecord(undefined)).toEqual({});

    expect(parseStringArray('["a","b",3,null]')).toEqual(["a", "b"]);
    expect(parseStringArray("not json")).toEqual([]);
    expect(parseRecord('{"a":1}')).toEqual({ a: 1 });
    expect(parseRecord("[1]")).toBeNull();
    expect(parseRecord(null)).toBeNull();
    expect(parseRecord("{bad")).toBeNull();
    expect(parseInputSchema("bad")).toEqual({
      type: "object",
      properties: {},
    });
    expect(parseInputSchema('{"type":"object","properties":{}}')).toEqual({
      type: "object",
      properties: {},
    });
    expect(parseAnnotations('{"readOnlyHint":true}')).toEqual({
      readOnlyHint: true,
    });
    expect(parseAnnotations(null)).toBeNull();

    expect(slugify("My Cool-Server!!")).toBe("my_cool_server");
    expect(slugify("!!!")).toBe("x");
    expect(policyConnectorFor("srv-1")).toBe("mcp:srv-1");
    expect(toTransportKind("http")).toBe("http");
    expect(toTransportKind("sse")).toBe("sse");
    expect(toTransportKind("stdio")).toBe("stdio");
    expect(toTransportKind("websocket")).toBe("http");
    expect(toServerStatus("starting")).toBe("starting");
    expect(toServerStatus("unknown")).toBe("disconnected");
  });

  it("reads and writes Vault header/env secret records", () => {
    const secrets = new Map<string, string>();
    let deleteCalls = 0;
    const vault = {
      getSecret: (scope: string, name: string) =>
        secrets.get(`${scope}/${name}`) ?? null,
      putSecret: (scope: string, name: string, value: string) => {
        secrets.set(`${scope}/${name}`, value);
      },
      deleteSecret: (scope: string, name: string) => {
        deleteCalls += 1;
        return secrets.delete(`${scope}/${name}`);
      },
    };

    writeMcpSecretRecord(vault, "srv-1", "headers", {
      Authorization: "Bearer secret",
    });
    expect(secrets.get("connector_mcp/srv-1:headers")).toBe(
      '{"Authorization":"Bearer secret"}',
    );
    expect(readMcpSecretRecord(vault, "srv-1", "headers")).toEqual({
      Authorization: "Bearer secret",
    });

    secrets.set(
      "connector_mcp/srv-1:env",
      JSON.stringify({ TOKEN: "abc", IGNORED: 42, EMPTY: " " }),
    );
    expect(readMcpSecretRecord(vault, "srv-1", "env")).toEqual({
      TOKEN: "abc",
      EMPTY: " ",
    });
    secrets.set("connector_mcp/srv-1:env", "{malformed");
    expect(readMcpSecretRecord(vault, "srv-1", "env")).toEqual({});

    writeMcpSecretRecord(vault, "srv-1", "headers", {});
    expect(deleteCalls).toBe(1);
    expect(secrets.has("connector_mcp/srv-1:headers")).toBe(false);
  });

  it("maps MCP tool and server DTOs with Sentinel policy overrides", () => {
    const explicit = buildToolDto(
      mcpToolFixture(),
      new McpPolicyIndex([
        policyFixture({ id: "policy-explicit", effect: "allow" }),
      ]),
    );
    expect(explicit).toMatchObject({
      id: "tool-1",
      serverId: "srv-1",
      name: "Save_Note",
      readOnly: false,
      defaultEffect: "ask",
      effect: "allow",
      policyId: "policy-explicit",
      isOverride: true,
      discoveredAt: "2026-03-15T00:00:00.000Z",
    });
    expect(explicit.inputSchema).toEqual({
      type: "object",
      properties: { text: { type: "string" } },
    });
    expect(explicit.annotations).toEqual({ readOnlyHint: false });

    const fallback = buildToolDto(
      mcpToolFixture({ policyId: "missing" }),
      new McpPolicyIndex([
        policyFixture({
          id: "policy-auto",
          connector: "mcp:srv-1",
          action: "save_note",
          effect: "deny",
        }),
      ]),
    );
    expect(fallback).toMatchObject({
      effect: "deny",
      policyId: "policy-auto",
      isOverride: true,
    });

    const defaults = buildToolDto(
      mcpToolFixture({
        policyId: null,
        defaultEffect: "allow",
        inputSchema: "bad",
        annotations: null,
      }),
      new McpPolicyIndex([]),
    );
    expect(defaults).toMatchObject({
      effect: "allow",
      defaultEffect: "allow",
      policyId: null,
      isOverride: false,
      annotations: null,
    });
    expect(defaults.inputSchema).toEqual({ type: "object", properties: {} });

    const server = buildServerDto(
      mcpServerFixture(),
      [mcpToolFixture()],
      new McpPolicyIndex([
        policyFixture({ id: "policy-explicit", effect: "allow" }),
      ]),
    );
    expect(server).toMatchObject({
      id: "srv-1",
      name: "Local Notes",
      transport: "stdio",
      url: null,
      command: "node",
      args: ["server.js", "--flag"],
      headerNames: [],
      envNames: ["MCP_TOKEN"],
      enabled: true,
      status: "connected",
      serverName: "notes",
      serverVersion: "1.2.3",
      protocolVersion: "2025-03-26",
      restartCount: 2,
      createdAt: "2026-03-15T00:00:00.000Z",
      updatedAt: "2026-03-16T01:00:00.000Z",
    });
    expect(server.tools).toHaveLength(1);
    expect(server.tools[0]?.effect).toBe("allow");

    expect(
      buildServerDto(
        mcpServerFixture({ transport: "http", status: "unexpected", url: "https://mcp.example" }),
        [],
        new McpPolicyIndex([]),
      ),
    ).toMatchObject({ transport: "http", status: "disconnected" });
  });
});
