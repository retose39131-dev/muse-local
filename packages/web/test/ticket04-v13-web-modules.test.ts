import { afterEach, describe, expect, it } from "vitest";
import type {
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
  RunStepDto,
  SubagentDetailDto,
  SubagentDto,
} from "@muse/shared";
import type { TimelineItem } from "../src/hooks/use-task-detail";
import {
  applyRunUpdatedToDetail,
  enrichStep,
  mergeStepDetail,
  mergeSteps,
  parseBrowserSnapshot,
  parseModelDetail,
  upsertSubagent,
} from "../src/lib/task-detail-parser";
import {
  localeCode,
  setCurrentLocale,
  translateError,
  translateText,
  zhTranslations,
} from "../src/lib/i18n";
import { zhBaseTranslations } from "../src/lib/i18n-zh-base";
import { zhExtra } from "../src/lib/i18n-zh-extra";

function makeStep(overrides: Partial<RunStepDto> = {}): RunStepDto {
  return {
    id: 1,
    runId: "run-1",
    stepIndex: 0,
    kind: "tool",
    status: "completed",
    provider: null,
    model: null,
    toolName: "bash",
    inputTokens: null,
    outputTokens: null,
    detail: null,
    output: null,
    error: null,
    durationMs: null,
    subagentIndex: null,
    subagentLabel: null,
    iconKind: "tool",
    startedAt: "2026-12-28T10:00:00.000Z",
    completedAt: "2026-12-28T10:00:01.000Z",
    ...overrides,
  };
}

function makeSubagent(overrides: Partial<SubagentDto> = {}): SubagentDto {
  return {
    index: 0,
    number: "00",
    label: "Sub-agent 00",
    task: "Research",
    status: "running",
    statusPhrase: null,
    summary: null,
    inputTokens: 0,
    outputTokens: 0,
    startedAt: "2026-12-28T10:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

afterEach(() => {
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
});

describe("Ticket 04 v13 task-detail-parser", () => {
  it("parses valid model detail JSON and falls back safely for malformed input", () => {
    expect(parseModelDetail(null)).toEqual({
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    });
    expect(parseModelDetail("{not-json")).toEqual({
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    });
    expect(parseModelDetail("[]")).toEqual({
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    });

    const parsed = parseModelDetail(
      JSON.stringify({
        reasoning: "Checked the inbox first.",
        textPreview: "Summary of findings",
        hasVisibleContent: true,
        toolCalls: [
          { name: "gmail_search", argumentsSummary: '{"query":"today"}' },
          { name: "no_args" },
          { argumentsSummary: "missing name" },
          null,
        ],
      }),
    );
    expect(parsed).toEqual({
      reasoning: "Checked the inbox first.",
      summaryText: "Summary of findings",
      toolCalls: [
        { name: "gmail_search", argumentsSummary: '{"query":"today"}' },
        { name: "no_args", argumentsSummary: "" },
      ],
      toolCallSummary:
        'gmail_search {"query":"today"}\nno_args',
      hasVisibleContent: true,
    });

    expect(
      parseModelDetail(
        JSON.stringify({ reasoning: "   ", textPreview: " ", toolCalls: [] }),
      ),
    ).toEqual({
      reasoning: null,
      summaryText: null,
      toolCalls: [],
      toolCallSummary: null,
      hasVisibleContent: false,
    });
  });

  it("parses browser snapshots only when url and title are strings", () => {
    expect(parseBrowserSnapshot(null)).toBeNull();
    expect(parseBrowserSnapshot("not-json")).toBeNull();
    expect(parseBrowserSnapshot('{"url":"https://example.com"}')).toBeNull();
    expect(
      parseBrowserSnapshot(
        JSON.stringify({ url: "https://example.com", title: "Example" }),
      ),
    ).toEqual({ url: "https://example.com", title: "Example", text: null });
    expect(
      parseBrowserSnapshot(
        JSON.stringify({
          url: "https://example.com/docs",
          title: "Docs",
          text: "Hello",
        }),
      ),
    ).toEqual({
      url: "https://example.com/docs",
      title: "Docs",
      text: "Hello",
    });
  });

  it("enriches steps with model detail, default artifacts and browser snapshots", () => {
    const modelStep = enrichStep(
      makeStep({
        kind: "model",
        status: "completed",
        detail: JSON.stringify({
          reasoning: "Step reasoning",
          toolCalls: [{ name: "memory_search", argumentsSummary: "muse" }],
          hasVisibleContent: true,
        }),
      }),
    ) as RunStepDetailDto;
    expect(modelStep.reasoning).toBe("Step reasoning");
    expect(modelStep.toolCalls).toEqual([
      { name: "memory_search", argumentsSummary: "muse" },
    ]);
    expect(modelStep.toolCallSummary).toBe("memory_search muse");
    expect(modelStep.hasVisibleContent).toBe(true);
    expect(modelStep.artifacts).toEqual([]);
    expect(modelStep.isEmptyModelTurn).toBe(false);

    const emptyTurn = enrichStep(
      makeStep({ kind: "model", status: "completed" }),
    ) as RunStepDetailDto;
    expect(emptyTurn.isEmptyModelTurn).toBe(true);

    const browserStep = enrichStep(
      makeStep({
        kind: "tool",
        iconKind: "browser",
        output: JSON.stringify({
          url: "https://example.com",
          title: "Example",
          text: "Body",
        }),
      }),
    ) as RunStepDetailDto;
    expect(browserStep.browserSnapshot).toEqual({
      url: "https://example.com",
      title: "Example",
      text: "Body",
    });
    expect(browserStep.iconKind).toBe("browser");
  });

  it("merges incoming steps without dropping prior detail and sorts the timeline", () => {
    const existing = enrichStep(
      makeStep({
        id: 2,
        stepIndex: 1,
        kind: "model",
        detail: JSON.stringify({
          reasoning: "Original reasoning",
          textPreview: "Original summary",
          toolCalls: [{ name: "bash", argumentsSummary: "ls" }],
          hasVisibleContent: true,
        }),
      }),
    ) as RunStepDetailDto;
    const mergedSame = mergeStepDetail(
      existing,
      makeStep({
        id: 2,
        stepIndex: 1,
        kind: "model",
        detail: null,
        status: "completed",
      }),
    );
    expect(mergedSame.reasoning).toBe("Original reasoning");
    expect(mergedSame.summaryText).toBe("Original summary");
    expect(mergedSame.toolCalls).toEqual([
      { name: "bash", argumentsSummary: "ls" },
    ]);
    expect(mergedSame.hasVisibleContent).toBe(true);

    const merged = mergeSteps(
      [existing],
      [
        makeStep({ id: 1, stepIndex: 0 }),
        makeStep({ id: 3, stepIndex: 2 }),
      ],
    );
    expect(merged.map((step) => step.id)).toEqual([1, 2, 3]);
    expect(merged[1]?.reasoning).toBe("Original reasoning");
  });

  it("upserts subagents while preserving accumulated steps and index order", () => {
    const existing: SubagentDetailDto[] = [
      {
        ...makeSubagent({ index: 1, number: "01", task: "Old task" }),
        steps: [enrichStep(makeStep({ id: 9, stepIndex: 0 }))],
      },
    ];
    const inserted = upsertSubagent(
      existing,
      makeSubagent({ index: 0, number: "00", task: "First" }),
    );
    expect(inserted.map((agent) => agent.index)).toEqual([0, 1]);
    expect(inserted[0]?.steps).toEqual([]);

    const updated = upsertSubagent(inserted, makeSubagent({
      index: 1,
      number: "01",
      task: "Updated task",
      status: "completed",
    }));
    expect(updated.map((agent) => agent.index)).toEqual([0, 1]);
    expect(updated[1]?.task).toBe("Updated task");
    expect(updated[1]?.status).toBe("completed");
    expect(updated[1]?.steps).toHaveLength(1);

    const item: TimelineItem = { id: "main-1", step: inserted[0]!.steps[0] ?? enrichStep(makeStep()) };
    expect(item.id).toBe("main-1");
  });

  it("applies run.updated events to main and subagent step timelines cleanly", () => {
    const baseRun: RunDto = {
      id: "run-1",
      threadId: "main",
      trigger: "user",
      routineId: null,
      status: "running",
      title: "Initial",
      summary: "Keep summary",
      activitySummary: null,
      statusPhrase: "Working",
      inputTokens: 10,
      outputTokens: 5,
      startedAt: "2026-12-28T10:00:00.000Z",
      completedAt: null,
      steps: [],
    };
    const detail: RunDetailResponse = {
      runId: "run-1",
      threadId: "main",
      title: "Initial",
      summary: "Keep summary",
      activitySummary: null,
      statusPhrase: "Working",
      status: "running",
      inputTokens: 10,
      outputTokens: 5,
      startedAt: "2026-12-28T10:00:00.000Z",
      completedAt: null,
      run: baseRun,
      mainSteps: [enrichStep(makeStep({ id: 1, stepIndex: 0 }))],
      subagents: [{ ...makeSubagent({ index: 1, number: "01" }), steps: [] }],
      browser: null,
    };
    const updated = applyRunUpdatedToDetail(detail, {
      ...baseRun,
      status: "completed",
      title: "Finished",
      summary: null,
      inputTokens: 40,
      outputTokens: 20,
      completedAt: "2026-12-28T10:01:00.000Z",
      steps: [
        makeStep({ id: 2, stepIndex: 1, subagentIndex: null }),
        makeStep({ id: 3, stepIndex: 0, subagentIndex: 1 }),
      ],
    });
    expect(updated.title).toBe("Finished");
    expect(updated.summary).toBe("Keep summary");
    expect(updated.mainSteps.map((step) => step.id)).toEqual([1, 2]);
    expect(updated.subagents[0]?.steps.map((step) => step.id)).toEqual([3]);
  });
});

describe("Ticket 04 v13 i18n dictionary split", () => {
  it("merges the extracted base Chinese catalog with extra entries and keeps literal parity", () => {
    expect(zhBaseTranslations["Main Chat"]).toBe("主聊天");
    expect(zhBaseTranslations["{count} steps"]).toBe("{count} 步");
    expect(zhTranslations["Main Chat"]).toBe(zhBaseTranslations["Main Chat"]);
    expect(zhTranslations["Inbox"]).toBeTruthy();
    expect(zhBaseTranslations["Scheduled tasks"]).toBe("定时任务");
    expect(zhExtra["Scheduled tasks"]).toBeUndefined();

    const extraKeys = new Set(Object.keys(zhExtra));
    for (const [key, value] of Object.entries(zhBaseTranslations)) {
      expect(value.trim().length, key).toBeGreaterThan(0);
      expect(translateText("en", key), key).toBe(key);
      expect(translateText("zh-CN", key), key).toBe(
        extraKeys.has(key) ? zhTranslations[key] : value,
      );
    }
    expect(zhTranslations["Missing canonical key"]).toBeUndefined();
    expect(translateText("en", "Missing canonical key")).toBe(
      "Missing canonical key",
    );
    expect(translateText("zh-CN", "Missing canonical key")).toBe(
      "Missing canonical key",
    );
  });

  it("interpolates variables and translates runtime errors across locales", () => {
    expect(translateText("zh-CN", "{count} steps", { count: 3 })).toBe("3 步");
    expect(translateText("en", "{count} steps", { count: 3 })).toBe(
      "3 steps",
    );
    expect(
      translateText("zh-CN", "Passphrase must be at least {min} characters.", {
        min: 8,
      }),
    ).toBe("通行短语至少需要 8 个字符。");
    expect(
      translateText("zh-CN", "Goal {percent}%", { percent: 42 }),
    ).toBe("目标 42%");

    setCurrentLocale("en");
    expect(translateError("Something went wrong. Please try again.")).toBe(
      "Something went wrong. Please try again.",
    );
    expect(localeCode()).toBe("en-US");
    expect(localeCode("zh-CN")).toBe("zh-CN");

    setCurrentLocale("zh-CN");
    expect(translateError("Something went wrong. Please try again.")).toBe(
      "出现了一些问题，请重试。",
    );
    expect(localeCode()).toBe("zh-CN");
    expect(localeCode("en")).toBe("en-US");
  });
});
