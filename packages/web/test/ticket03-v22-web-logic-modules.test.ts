import { createElement, StrictMode, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  GoalDto,
  MemoryDto,
  RoutineDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import {
  buildCommandPaletteResults,
  groupCommandPaletteResults,
  type CommandPaletteActions,
} from "../src/lib/command-palette-results";
import { useCommandPalette } from "../src/hooks/use-command-palette";
import {
  COMMON_OWNER_TIMEZONES as extractedCommonOwnerTimezones,
  buildOwnerTimezoneOptions as extractedBuildOwnerTimezoneOptions,
  describeCronSchedule as extractedDescribeCronSchedule,
  describeRoutineCadence as extractedDescribeRoutineCadence,
} from "../src/lib/schedule-cron";
import {
  COMMON_OWNER_TIMEZONES,
  buildOwnerTimezoneOptions,
  dateKeyInTimeZone,
  describeCronSchedule,
  describeRoutineCadence,
  formatActivityDateLabel,
  formatActivityTime,
  formatScheduleTime,
  fromDateTimeLocalInput,
  toDateTimeLocalInput,
} from "../src/lib/schedule";
import {
  LocaleProvider,
  setCurrentLocale,
  translateText,
} from "../src/lib/i18n";

function makeThread(overrides: Partial<ThreadDto> = {}): ThreadDto {
  return {
    id: "t-1",
    kind: "side",
    title: "Side Thread",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "art-1",
    title: "Report",
    fileName: "report.md",
    kind: "markdown",
    mimeType: "text/markdown",
    size: 42,
    threadId: "main",
    runId: null,
    createdAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeGoal(overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id: "goal-1",
    title: "Read more",
    description: "Daily reading habit",
    kind: "goal",
    category: "productivity",
    status: "active",
    checkInCron: null,
    routineId: null,
    progress: 20,
    lastCheckInAt: null,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeSystemFile(
  overrides: Partial<SystemFileEntryDto> = {},
): SystemFileEntryDto {
  return {
    name: "SOUL.md",
    path: "SOUL.md",
    kind: "file",
    size: 120,
    updatedAt: "2026-12-10T00:00:00.000Z",
    description: "Core persona",
    editable: true,
    isCore: true,
    ...overrides,
  };
}

function makeMemory(overrides: Partial<MemoryDto> = {}): MemoryDto {
  return {
    id: 1,
    content: "Prefers concise summaries",
    category: "preference",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r-1",
    name: "Morning digest",
    scheduleType: "cron",
    cronExpression: "0 8 * * *",
    runAt: null,
    timezone: "Asia/Shanghai",
    instruction: "Summarize updates",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: null,
    completedAt: null,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeActions(): CommandPaletteActions {
  return {
    onClose: vi.fn(),
    onSelectThread: vi.fn(),
    onOpenSystemFile: vi.fn(),
    onOpenArtifact: vi.fn(),
    onOpenGoal: vi.fn(),
    onOpenRoutine: vi.fn(),
    onOpenMemory: vi.fn(),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function localeWrapper(strict = false) {
  return ({ children }: { children: ReactNode }) => {
    const provider = createElement(LocaleProvider, null, children);
    return strict ? createElement(StrictMode, null, provider) : provider;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
});

describe("Ticket 03 v22 command-palette-results pure helpers", () => {
  it("lists up to 10 non-archived recent threads sorted by updatedAt desc and id asc", () => {
    const threads: ThreadDto[] = [
      makeThread({
        id: "archived",
        title: "Archived",
        archived: true,
        updatedAt: "2026-12-29T00:00:00.000Z",
      }),
      makeThread({
        id: "main",
        kind: "main",
        title: "Main Chat",
        updatedAt: "2026-12-25T00:00:00.000Z",
        preview: "Latest note",
      }),
      ...Array.from({ length: 11 }, (_, idx) =>
        makeThread({
          id: `t-${String(idx).padStart(2, "0")}`,
          title: `Thread ${idx}`,
          updatedAt:
            idx < 2
              ? "2026-12-24T00:00:00.000Z"
              : `2026-12-${String(10 + idx).padStart(2, "0")}T00:00:00.000Z`,
        }),
      ),
    ];
    const actions = makeActions();
    const results = buildCommandPaletteResults({
      query: "   ",
      threads,
      artifacts: [makeArtifact()],
      goals: [makeGoal()],
      systemFiles: [makeSystemFile()],
      memories: [makeMemory()],
      routines: [makeRoutine()],
      locale: "zh-CN",
      t: (text, vars) => translateText("zh-CN", text, vars),
      actions,
      now: new Date("2026-12-29T12:00:00.000Z"),
    });

    expect(results).toHaveLength(10);
    expect(results.every((item) => item.kind === "thread")).toBe(true);
    expect(results[0]?.title).toBe("主聊天");
    expect(results[0]?.subtitle).toBe("Latest note");
    expect(results[0]?.timeLabel).toBeTruthy();
    expect(results.some((item) => item.id === "thread-archived")).toBe(false);
    expect(results[1]?.id).toBe("thread-t-00");
    expect(results[2]?.id).toBe("thread-t-01");

    const groupsZh = groupCommandPaletteResults(
      results,
      " ",
      (text, vars) => translateText("zh-CN", text, vars),
    );
    expect(groupsZh).toHaveLength(1);
    expect(groupsZh[0]?.id).toBe("recent");
    expect(groupsZh[0]?.label).toBe("最近对话");

    const groupsEn = groupCommandPaletteResults(
      results,
      "",
      (text, vars) => translateText("en", text, vars),
    );
    expect(groupsEn[0]?.label).toBe("Recent Chats");
  });

  it("ranks exact/prefix/substring title matches ahead of secondary fields across all 6 kinds and caps at 30", () => {
    const actions = makeActions();
    const t = (text: string, vars?: Record<string, string | number>) =>
      translateText("en", text, vars);
    const results = buildCommandPaletteResults({
      query: "alpha",
      threads: [
        makeThread({ id: "th-sub", title: "My alpha notes" }),
        makeThread({ id: "th-body", title: "Other", preview: "mentions alpha" }),
        makeThread({ id: "th-exact", title: "Alpha" }),
        makeThread({ id: "th-prefix", title: "Alpha plan" }),
      ],
      artifacts: [
        makeArtifact({ id: "a-file", title: "Summary", fileName: "alpha.md" }),
        makeArtifact({ id: "a-exact", title: "alpha", fileName: "doc.md" }),
      ],
      goals: [makeGoal({ id: "g-1", title: "Alpha goal", kind: "tracking" })],
      systemFiles: [
        makeSystemFile({ name: "alpha-dir", path: "alpha-dir", kind: "directory" }),
        makeSystemFile({ name: "alpha.md", path: "notes/alpha.md", kind: "file" }),
      ],
      memories: [makeMemory({ id: 7, content: "Alpha preference" })],
      routines: [
        makeRoutine({
          id: "r-once",
          name: "Alpha reminder",
          scheduleType: "once",
          cronExpression: null,
        }),
      ],
      locale: "en",
      t,
      actions,
      now: new Date("2026-12-29T12:00:00.000Z"),
    });

    expect(
      results.filter((item) => item.kind === "thread").map((item) => item.id),
    ).toEqual([
      "thread-th-exact",
      "thread-th-prefix",
      "thread-th-sub",
      "thread-th-body",
    ]);
    expect(
      results.filter((item) => item.kind === "artifact").map((item) => item.id),
    ).toEqual(["artifact-a-exact", "artifact-a-file"]);
    expect(
      results
        .filter((item) => item.kind === "system_file")
        .map((item) => item.id),
    ).toEqual(["system-file-notes/alpha.md"]);

    for (const item of results) item.action();
    expect(actions.onSelectThread).toHaveBeenCalledWith("th-exact");
    expect(actions.onOpenArtifact).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a-exact" }),
    );
    expect(actions.onOpenGoal).toHaveBeenCalledWith("g-1");
    expect(actions.onOpenSystemFile).toHaveBeenCalledWith("notes/alpha.md");
    expect(actions.onOpenMemory).toHaveBeenCalledTimes(1);
    expect(actions.onOpenRoutine).toHaveBeenCalledWith("r-once");
    expect(actions.onClose).toHaveBeenCalledTimes(results.length);

    const groups = groupCommandPaletteResults(results, "alpha", t);
    expect(groups.map((group) => [group.id, group.label])).toEqual([
      ["thread", "Threads"],
      ["artifact", "Artifacts"],
      ["goal", "Goals"],
      ["system_file", "System Files"],
      ["memory", "Memory"],
      ["routine", "Routines"],
    ]);

    const manyArtifacts = Array.from({ length: 40 }, (_, index) =>
      makeArtifact({
        id: `art-${index}`,
        title: `alpha-${index}`,
        fileName: `a-${index}.md`,
      }),
    );
    const capped = buildCommandPaletteResults({
      query: "alpha",
      threads: [],
      artifacts: manyArtifacts,
      goals: [],
      systemFiles: [],
      memories: [],
      routines: [],
      locale: "en",
      t,
      actions: makeActions(),
    });
    expect(capped).toHaveLength(30);
  });
});

describe("Ticket 03 v22 useCommandPalette concurrency guards", () => {
  it("ignores stale out-of-order responses and errors across rapid reopen", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const firstArtifacts = deferred<Response>();
    const secondArtifacts = deferred<Response>();
    let artifactCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request) => {
        const url = String(input);
        if (url === "/api/artifacts") {
          artifactCall += 1;
          return artifactCall === 1
            ? firstArtifacts.promise
            : secondArtifacts.promise;
        }
        if (url === "/api/goals") return Promise.resolve(jsonResponse({ goals: [] }));
        if (url === "/api/system-files") {
          return Promise.resolve(jsonResponse({ files: [] }));
        }
        if (url === "/api/memories") {
          return Promise.resolve(jsonResponse({ memories: [] }));
        }
        if (url === "/api/routines") {
          return Promise.resolve(jsonResponse({ routines: [] }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { result, rerender } = renderHook(
      ({ open }: { open: boolean }) =>
        useCommandPalette({
          open,
          threads: [],
          onClose: vi.fn(),
          onSelectThread: vi.fn(),
          onOpenSystemFile: vi.fn(),
          onOpenArtifact: vi.fn(),
          onOpenGoal: vi.fn(),
          onOpenRoutine: vi.fn(),
          onOpenMemory: vi.fn(),
        }),
      { initialProps: { open: true }, wrapper: localeWrapper(false) },
    );

    // Close and immediately reopen to trigger request #2 while request #1 is pending.
    rerender({ open: false });
    rerender({ open: true });

    await act(async () => {
      secondArtifacts.resolve(
        jsonResponse({
          artifacts: [makeArtifact({ id: "fresh", title: "Fresh Report" })],
        }),
      );
      await Promise.resolve();
    });

    act(() => result.current.setQuery("Report"));
    await waitFor(() => {
      expect(result.current.results.map((item) => item.title)).toEqual([
        "Fresh Report",
      ]);
    });

    // Late rejection from request #1 must not overwrite state or set error.
    await act(async () => {
      firstArtifacts.reject(new Error("stale network error"));
      await Promise.resolve();
    });

    expect(result.current.error).toBeNull();
    expect(result.current.results.map((item) => item.title)).toEqual([
      "Fresh Report",
    ]);
  });

  it("survives unmount during in-flight loads and handles StrictMode keyboard navigation", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const pending = deferred<Response>();
    let releaseImmediately = false;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request) => {
        const url = String(input);
        if (url === "/api/artifacts") {
          return releaseImmediately
            ? Promise.resolve(
                jsonResponse({
                  artifacts: [
                    makeArtifact({ id: "a-1", title: "Alpha One" }),
                    makeArtifact({ id: "a-2", title: "Alpha Two" }),
                  ],
                }),
              )
            : pending.promise;
        }
        if (url === "/api/goals") return Promise.resolve(jsonResponse({ goals: [] }));
        if (url === "/api/system-files") {
          return Promise.resolve(jsonResponse({ files: [] }));
        }
        if (url === "/api/memories") {
          return Promise.resolve(jsonResponse({ memories: [] }));
        }
        if (url === "/api/routines") {
          return Promise.resolve(jsonResponse({ routines: [] }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const unmountedHook = renderHook(
      () =>
        useCommandPalette({
          open: true,
          threads: [],
          onClose: vi.fn(),
          onSelectThread: vi.fn(),
          onOpenSystemFile: vi.fn(),
          onOpenArtifact: vi.fn(),
          onOpenGoal: vi.fn(),
          onOpenRoutine: vi.fn(),
          onOpenMemory: vi.fn(),
        }),
      { wrapper: localeWrapper(false) },
    );
    unmountedHook.unmount();

    await act(async () => {
      pending.resolve(
        jsonResponse({
          artifacts: [makeArtifact({ id: "late", title: "Late Artifact" })],
        }),
      );
      await Promise.resolve();
    });

    releaseImmediately = true;
    const onOpenArtifact = vi.fn();
    const onClose = vi.fn();
    const strictHook = renderHook(
      () =>
        useCommandPalette({
          open: true,
          threads: [],
          onClose,
          onSelectThread: vi.fn(),
          onOpenSystemFile: vi.fn(),
          onOpenArtifact,
          onOpenGoal: vi.fn(),
          onOpenRoutine: vi.fn(),
          onOpenMemory: vi.fn(),
        }),
      { wrapper: localeWrapper(true) },
    );

    act(() => strictHook.result.current.setQuery("Alpha"));
    await waitFor(() => expect(strictHook.result.current.results).toHaveLength(2));
    act(() => strictHook.result.current.moveToEnd());
    expect(strictHook.result.current.activeIndex).toBe(1);
    act(() => strictHook.result.current.moveToStart());
    expect(strictHook.result.current.activeIndex).toBe(0);
    act(() => strictHook.result.current.moveSelection(1));
    expect(strictHook.result.current.activeIndex).toBe(1);
    act(() => strictHook.result.current.runActive());
    expect(onOpenArtifact).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a-2" }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 03 v22 schedule-cron and schedule helpers", () => {
  it("re-exports timezone and cron helpers identically from schedule.ts", () => {
    expect(COMMON_OWNER_TIMEZONES).toBe(extractedCommonOwnerTimezones);
    expect(buildOwnerTimezoneOptions).toBe(extractedBuildOwnerTimezoneOptions);
    expect(describeCronSchedule).toBe(extractedDescribeCronSchedule);
    expect(describeRoutineCadence).toBe(extractedDescribeRoutineCadence);
  });

  it("builds deduplicated trimmed Owner timezone options", () => {
    const options = buildOwnerTimezoneOptions(
      "  Pacific/Auckland  ",
      "UTC",
      "",
      null,
      undefined,
      "Asia/Shanghai",
      "Europe/Paris",
    );
    expect(options.slice(0, COMMON_OWNER_TIMEZONES.length)).toEqual([
      ...COMMON_OWNER_TIMEZONES,
    ]);
    expect(options.slice(COMMON_OWNER_TIMEZONES.length)).toEqual([
      "Pacific/Auckland",
      "Europe/Paris",
    ]);
    expect(new Set(options).size).toBe(options.length);
  });

  it("describes cron shortcuts, intervals, daily, weekday, fallback, and one-shot cadences in zh-CN and en", () => {
    const cases: Array<[string | null | undefined, string, string]> = [
      ["", "", ""],
      [null, "", ""],
      ["@hourly", "每小时", "Every hour"],
      ["@daily", "每天 0:00", "Daily 0:00"],
      ["@midnight", "每天 0:00", "Daily 0:00"],
      ["@weekly", "每周日 0:00", "Sundays 0:00"],
      ["@monthly", "每月 1 日 0:00", "Monthly 1st 0:00"],
      ["@yearly", "每年 1 月 1 日 0:00", "Yearly Jan 1 0:00"],
      ["@annually", "每年 1 月 1 日 0:00", "Yearly Jan 1 0:00"],
      ["*/15 * * * *", "每15分钟", "Every 15 min"],
      ["0 */6 * * *", "每6小时", "Every 6h"],
      ["5 * * * *", "每小时第 5 分", "Hourly at :05"],
      ["30 8 * * *", "每天 8:30", "Daily 08:30"],
      ["15 9 * * 1", "每周一 9:15", "Every Mon 09:15"],
      ["0 7 * * 7", "每周日 7:00", "Every Sun 07:00"],
      ["0 9 15 * *", "0 9 15 * *", "0 9 15 * *"],
      ["invalid-cron", "invalid-cron", "invalid-cron"],
    ];

    for (const [expr, expectedZh, expectedEn] of cases) {
      expect(describeCronSchedule(expr, "zh-CN")).toBe(expectedZh);
      expect(describeCronSchedule(expr, "en")).toBe(expectedEn);
    }

    expect(describeRoutineCadence("once", "0 8 * * *", "zh-CN")).toBe("一次");
    expect(describeRoutineCadence("once", "0 8 * * *", "en")).toBe("One-time");
    expect(describeRoutineCadence("cron", "0 */6 * * *", "zh-CN")).toBe(
      "每6小时",
    );
    expect(describeRoutineCadence("cron", "0 */6 * * *", "en")).toBe(
      "Every 6h",
    );
  });

  it("formats schedule times, datetime-local inputs, date keys, and activity labels across timezones and fallbacks", () => {
    const now = new Date("2026-05-20T04:00:00.000Z");

    expect(formatScheduleTime(null, "en", "Asia/Shanghai", now)).toBe("");
    expect(formatScheduleTime("not-a-date", "en", "Asia/Shanghai", now)).toBe(
      "",
    );
    expect(
      formatScheduleTime("2026-05-20T11:30:00.000Z", "zh-CN", "Asia/Shanghai", now),
    ).toBe("今天 19:30");
    expect(
      formatScheduleTime("2026-05-21T00:30:00.000Z", "en", "Asia/Shanghai", now),
    ).toBe("Tomorrow 08:30");
    expect(
      formatScheduleTime("2026-05-19T01:05:00.000Z", "en", "Asia/Shanghai", now),
    ).toBe("Yesterday 09:05");
    expect(
      formatScheduleTime("2026-05-25T01:05:00.000Z", "zh-CN", "Asia/Shanghai", now),
    ).toBe("5月25日 9:05");
    expect(
      formatScheduleTime("2026-05-25T01:05:00.000Z", "en", "Asia/Shanghai", now),
    ).toBe("May 25 09:05");

    // Invalid timezone falls back gracefully instead of throwing.
    expect(
      formatScheduleTime(
        "2026-05-20T11:30:00.000Z",
        "en",
        "Invalid/Zone",
        now,
      ),
    ).toBeTruthy();

    const iso = "2026-03-16T00:30:00.000Z";
    expect(toDateTimeLocalInput("", "Asia/Shanghai")).toBe("");
    expect(toDateTimeLocalInput("bad", "Asia/Shanghai")).toBe("");
    expect(toDateTimeLocalInput(iso, "Asia/Shanghai")).toBe("2026-03-16T08:30");
    expect(fromDateTimeLocalInput("2026-03-16T08:30", "Asia/Shanghai")).toBe(
      iso,
    );
    expect(toDateTimeLocalInput(iso, "America/New_York")).toBe(
      "2026-03-15T20:30",
    );
    expect(fromDateTimeLocalInput("2026-03-15T20:30", "America/New_York")).toBe(
      iso,
    );
    expect(fromDateTimeLocalInput("   ", "Asia/Shanghai")).toBeNull();
    expect(fromDateTimeLocalInput("not-a-time", "Invalid/Zone")).toBeNull();

    expect(dateKeyInTimeZone("bad", "Asia/Shanghai")).toBe("");
    expect(dateKeyInTimeZone("2026-05-20T22:00:00.000Z", "Asia/Shanghai")).toBe(
      "2026-05-21",
    );
    expect(
      dateKeyInTimeZone("2026-05-20T22:00:00.000Z", "America/New_York"),
    ).toBe("2026-05-20");

    expect(formatActivityDateLabel("bad-key", "en", "Asia/Shanghai", now)).toBe(
      "bad-key",
    );
    expect(
      formatActivityDateLabel("2026-05-20", "zh-CN", "Asia/Shanghai", now),
    ).toBe("今天");
    expect(
      formatActivityDateLabel("2026-05-19", "en", "Asia/Shanghai", now),
    ).toBe("Yesterday");
    expect(
      formatActivityDateLabel("2026-05-15", "zh-CN", "Asia/Shanghai", now),
    ).toBe("5月15日");
    expect(
      formatActivityDateLabel("2026-05-15", "en", "Asia/Shanghai", now),
    ).toBe("May 15");

    expect(formatActivityTime(null, "en", "Asia/Shanghai")).toBe("");
    expect(formatActivityTime("bad", "en", "Asia/Shanghai")).toBe("");
    expect(
      formatActivityTime("2026-05-20T11:57:00.000Z", "zh-CN", "Asia/Shanghai"),
    ).toBe("19:57");
    expect(
      formatActivityTime(
        "2026-05-20T11:57:00.000Z",
        "en",
        "America/New_York",
      ),
    ).toBe("07:57");
  });
});
