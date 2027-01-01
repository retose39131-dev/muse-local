import { describe, expect, it, vi } from "vitest";
import { AudioLines, FileText, Film, Globe, Image } from "lucide-react";
import type {
  ArtifactDto,
  FeedPostDto,
  GoalDto,
  IdeaDto,
  MemoryDto,
  RoutineDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import { translateText } from "../src/lib/i18n";
import {
  buildThreadPaletteResult,
  matchCommandPaletteDomains,
  resolveCommandPaletteThreadTitle,
  sortVisibleThreads,
  type BuildCommandPaletteResultsInput,
  type CommandPaletteActions,
} from "../src/lib/command-palette-builders";
import {
  mergeSearchThreads,
  rankMatches,
} from "../src/lib/command-palette-ranking";
import {
  LIBRARY_SECTIONS,
  SORT_OPTIONS,
  sortArtifacts,
  type LibrarySortMode,
} from "../src/lib/library-sort";
import { LibrarySelectionHeader } from "../src/components/library/library-selection-header";

function makeArtifact(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "artifact-base",
    title: "Base",
    fileName: "base.md",
    kind: "markdown",
    mimeType: "text/markdown",
    size: 100,
    threadId: "main",
    runId: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function makeThread(overrides: Partial<ThreadDto> = {}): ThreadDto {
  return {
    id: "thread-base",
    kind: "side",
    title: "Base Thread",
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

function makeGoal(overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id: "goal-base",
    title: "Base Goal",
    description: "Base goal description",
    kind: "goal",
    category: "productivity",
    status: "active",
    checkInCron: null,
    routineId: null,
    progress: 25,
    lastCheckInAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeFeedPost(overrides: Partial<FeedPostDto> = {}): FeedPostDto {
  return {
    id: "feed-base",
    title: "Base Feed",
    content: "Base feed content",
    summary: "Base feed summary",
    url: null,
    source: "Example",
    category: "news",
    tags: ["muse"],
    threadId: "main",
    runId: null,
    liked: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeIdea(overrides: Partial<IdeaDto> = {}): IdeaDto {
  return {
    id: "idea-base",
    category: "productivity",
    title: "Base Idea",
    description: "Base idea description",
    prompt: "Base idea prompt",
    status: "active",
    source: "agent",
    createdAt: "2026-12-01T00:00:00.000Z",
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
    content: "Base memory",
    category: "preference",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "routine-base",
    name: "Base Routine",
    scheduleType: "cron",
    cronExpression: "0 8 * * *",
    runAt: null,
    timezone: "Asia/Shanghai",
    instruction: "Base routine instruction",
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
    createdAt: "2026-12-01T00:00:00.000Z",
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
    onOpenFeed: vi.fn(),
    onOpenIdeas: vi.fn(),
  };
}

function makeTranslate() {
  return (text: string, vars?: Record<string, string | number>) =>
    translateText("en", text, vars);
}

function makePaletteInput(
  overrides: Partial<BuildCommandPaletteResultsInput> = {},
): BuildCommandPaletteResultsInput {
  return {
    query: "",
    threads: [],
    artifacts: [],
    goals: [],
    systemFiles: [],
    memories: [],
    routines: [],
    locale: "en",
    t: makeTranslate(),
    actions: makeActions(),
    now: new Date("2026-12-29T12:00:00.000Z"),
    ...overrides,
  };
}

describe("Ticket 02 v30 Slice 1: library-sort catalog metadata", () => {
  it("exposes catalog metadata and sort options for every library filter", () => {
    expect(Object.keys(LIBRARY_SECTIONS).sort()).toEqual([
      "all",
      "documents",
      "images",
      "podcasts",
      "system",
      "videos",
      "web",
    ]);
    expect(LIBRARY_SECTIONS.all).toEqual({
      title: "All artifacts",
      createLabel: "Create space",
      prompt:
        "Create a new Space in my Library and call create_space directly to publish it under Spaces.",
      emptyTitle: "No Artifacts yet.",
    });
    expect(LIBRARY_SECTIONS.web.title).toBe("Spaces");
    expect(LIBRARY_SECTIONS.web.emptyTitle).toBe("No spaces yet");
    expect(LIBRARY_SECTIONS.documents).toEqual({
      title: "Documents",
      createLabel: "Create document",
      prompt:
        "Create a new Document in my Library and call create_document directly to publish a Markdown document under Documents.",
      emptyTitle: "No documents yet",
    });
    expect(LIBRARY_SECTIONS.images.createLabel).toBe("Create image");
    expect(LIBRARY_SECTIONS.images.emptyTitle).toBe("No images yet");
    expect(LIBRARY_SECTIONS.videos.createLabel).toBe("Create video");
    expect(LIBRARY_SECTIONS.videos.emptyTitle).toBe("No videos yet");
    expect(LIBRARY_SECTIONS.podcasts.createLabel).toBe("Create podcast");
    expect(LIBRARY_SECTIONS.podcasts.emptyTitle).toBe("No podcasts yet");
    expect(LIBRARY_SECTIONS.system).toEqual({
      title: "System files",
      createLabel: "Create space",
      prompt:
        "Create a new Space in my Library and call create_space directly to publish it under Spaces.",
      emptyTitle: "This folder is empty.",
    });
    expect(SORT_OPTIONS).toEqual([
      { id: "last-opened", label: "Last opened" },
      { id: "last-modified", label: "Last modified" },
      { id: "newest", label: "Date created" },
      { id: "name-asc", label: "Title" },
    ]);
  });

  it("sorts artifacts deterministically for every sort mode with tie-breaking", () => {
    const alpha = makeArtifact({
      id: "a",
      title: "Alpha",
      size: 10,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-05T10:00:00.000Z",
      lastOpenedAt: "2026-12-08T10:00:00.000Z",
    });
    const beta = makeArtifact({
      id: "b",
      title: "Beta",
      size: 30,
      createdAt: "2026-12-04T10:00:00.000Z",
      updatedAt: "2026-12-06T10:00:00.000Z",
      lastOpenedAt: null,
    });
    const alphaTwin = makeArtifact({
      id: "c",
      title: "Alpha",
      size: 20,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-05T10:00:00.000Z",
      lastOpenedAt: "2026-12-08T10:00:00.000Z",
    });
    const delta = makeArtifact({
      id: "d",
      title: "Delta",
      size: 20,
      createdAt: "2026-12-07T10:00:00.000Z",
      updatedAt: undefined,
      lastOpenedAt: null,
    });
    const input = [alpha, beta, alphaTwin, delta];
    const expectedByMode: Array<{ mode: LibrarySortMode; expected: string[] }> = [
      { mode: "last-opened", expected: ["c", "a", "d", "b"] },
      { mode: "last-modified", expected: ["d", "b", "c", "a"] },
      { mode: "newest", expected: ["d", "b", "c", "a"] },
      { mode: "oldest", expected: ["a", "c", "b", "d"] },
      { mode: "name-asc", expected: ["a", "c", "b", "d"] },
      { mode: "name-desc", expected: ["d", "b", "c", "a"] },
      { mode: "size", expected: ["b", "c", "d", "a"] },
    ];

    for (const testCase of expectedByMode) {
      const sorted = sortArtifacts(input, testCase.mode);
      expect(sorted.map((artifact) => artifact.id)).toEqual(testCase.expected);
      expect(sorted).not.toBe(input);
    }
    expect(input.map((artifact) => artifact.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("Ticket 02 v30 Slice 1: library-toolbar backward-compatible re-exports", () => {
  it("keeps sort helpers, selection header, and empty icons available from library-toolbar", async () => {
    const toolbarModule = await import(
      "../src/components/library/library-toolbar"
    );
    expect(toolbarModule.LIBRARY_SECTIONS).toBe(LIBRARY_SECTIONS);
    expect(toolbarModule.SORT_OPTIONS).toBe(SORT_OPTIONS);
    expect(toolbarModule.sortArtifacts).toBe(sortArtifacts);
    expect(toolbarModule.LibrarySelectionHeader).toBe(LibrarySelectionHeader);
    expect(toolbarModule.emptyIconForFilter("all")).toBe(FileText);
    expect(toolbarModule.emptyIconForFilter("web")).toBe(Globe);
    expect(toolbarModule.emptyIconForFilter("documents")).toBe(FileText);
    expect(toolbarModule.emptyIconForFilter("images")).toBe(Image);
    expect(toolbarModule.emptyIconForFilter("videos")).toBe(Film);
    expect(toolbarModule.emptyIconForFilter("podcasts")).toBe(AudioLines);
    expect(toolbarModule.emptyIconForFilter("system")).toBe(FileText);
  });
});

describe("Ticket 02 v30 Slice 2: settings-controls backward-compatible re-exports", () => {
  it("keeps core row primitives on setting-row and re-exports extracted settings controls", async () => {
    const settingRowModule = await import(
      "../src/components/common/setting-row"
    );
    const settingsControlsModule = await import(
      "../src/components/common/settings-controls"
    );
    expect(typeof settingRowModule.SettingRow).toBe("function");
    expect(typeof settingRowModule.SettingsGroup).toBe("function");
    expect(settingRowModule.SettingsSelectRow).toBe(
      settingsControlsModule.SettingsSelectRow,
    );
    expect(settingRowModule.SettingsToggleRow).toBe(
      settingsControlsModule.SettingsToggleRow,
    );
    expect(settingRowModule.SettingsSubpageHeader).toBe(
      settingsControlsModule.SettingsSubpageHeader,
    );
  });
});

describe("Ticket 02 v30 Slice 3: command palette title, recency, and ranking seams", () => {
  it("resolves thread titles and sorts visible threads by recency with stable id ties", () => {
    const t = makeTranslate();
    expect(
      resolveCommandPaletteThreadTitle(
        makeThread({ kind: "main", title: "Anything" }),
        t,
      ),
    ).toBe("Main Chat");
    expect(
      resolveCommandPaletteThreadTitle(
        makeThread({ kind: "side", title: " Main Chat " }),
        t,
      ),
    ).toBe("Main Chat");
    expect(
      resolveCommandPaletteThreadTitle(
        makeThread({ kind: "side", title: "  Trip notes  " }),
        t,
      ),
    ).toBe("Trip notes");
    expect(
      resolveCommandPaletteThreadTitle(
        makeThread({ kind: "side", title: "   " }),
        t,
      ),
    ).toBe("New side chat");
    expect(
      resolveCommandPaletteThreadTitle(
        makeThread({ kind: "side", title: null }),
        t,
      ),
    ).toBe("New side chat");

    const threads = [
      makeThread({ id: "b", updatedAt: "2026-12-10T00:00:00.000Z" }),
      makeThread({
        id: "archived",
        archived: true,
        updatedAt: "2026-12-20T00:00:00.000Z",
      }),
      makeThread({ id: "a", updatedAt: "2026-12-10T00:00:00.000Z" }),
      makeThread({ id: "c", updatedAt: "2026-12-12T00:00:00.000Z" }),
    ];
    expect(sortVisibleThreads(threads).map((thread) => thread.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(threads.map((thread) => thread.id)).toEqual([
      "b",
      "archived",
      "a",
      "c",
    ]);
  });

  it("builds thread results with localized fallbacks and action wiring", () => {
    const actions = makeActions();
    const main = buildThreadPaletteResult(
      makeThread({ id: "main", kind: "main", title: null }),
      makeTranslate(),
      actions,
      "just now",
    );
    expect(main.id).toBe("thread-main");
    expect(main.kind).toBe("thread");
    expect(main.title).toBe("Main Chat");
    expect(main.subtitle).toBe("Main Chat");
    expect(main.timeLabel).toBe("just now");
    main.action();
    expect(actions.onSelectThread).toHaveBeenCalledWith("main");
    expect(actions.onClose).toHaveBeenCalledTimes(1);

    const side = buildThreadPaletteResult(
      makeThread({
        id: "side",
        title: "Trip",
        preview: "  packed bags  ",
      }),
      makeTranslate(),
      actions,
      "5m",
    );
    expect(side.title).toBe("Trip");
    expect(side.subtitle).toBe("packed bags");
    const sideFallback = buildThreadPaletteResult(
      makeThread({ id: "side-2", title: "Trip", preview: null }),
      makeTranslate(),
      actions,
      "5m",
    );
    expect(sideFallback.subtitle).toBe("Side Chat");
  });

  it("merges server search threads with fresh previews, recency order, and forced inclusion", () => {
    const clientAlpha = makeThread({
      id: "client-alpha",
      title: "Alpha",
      preview: "stale preview",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });
    const clientBeta = makeThread({
      id: "client-beta",
      title: "Beta",
      preview: "beta preview",
      updatedAt: "2026-12-08T00:00:00.000Z",
    });
    const serverAlpha = makeThread({
      id: "client-alpha",
      title: "Alpha",
      preview: "fresh server preview",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });
    const serverExtraOld = makeThread({
      id: "server-extra-old",
      title: "Gamma",
      preview: "remote older",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    const serverExtraNew = makeThread({
      id: "server-extra-new",
      title: "Delta",
      preview: "remote newer",
      updatedAt: "2026-12-11T00:00:00.000Z",
    });
    const sortedThreads = [clientAlpha, clientBeta];
    const merged = mergeSearchThreads(sortedThreads, [
      serverAlpha,
      serverExtraOld,
      serverExtraNew,
    ]);
    expect(merged.merged.map((thread) => thread.id)).toEqual([
      "client-alpha",
      "client-beta",
      "server-extra-new",
      "server-extra-old",
    ]);
    expect(merged.merged[0]?.preview).toBe("fresh server preview");
    expect([...merged.serverMatchedIds].sort()).toEqual([
      "client-alpha",
      "server-extra-new",
      "server-extra-old",
    ]);

    const untouched = mergeSearchThreads(sortedThreads, []);
    expect(untouched.merged.map((thread) => thread.id)).toEqual([
      "client-alpha",
      "client-beta",
    ]);
    expect(untouched.serverMatchedIds.size).toBe(0);

    const actions = makeActions();
    const input = makePaletteInput({
      threads: sortedThreads,
      searchedThreads: [serverAlpha, serverExtraOld, serverExtraNew],
      actions,
    });
    const results = matchCommandPaletteDomains(
      input,
      "alpha",
      sortedThreads,
    );
    expect(results.map((result) => result.id)).toEqual([
      "thread-client-alpha",
      "thread-server-extra-new",
      "thread-server-extra-old",
    ]);
    expect(results[0]?.subtitle).toBe("fresh server preview");
    expect(results[1]?.subtitle).toBe("remote newer");
    results[1]?.action();
    expect(actions.onSelectThread).toHaveBeenCalledWith("server-extra-new");
    expect(actions.onClose).toHaveBeenCalledTimes(1);
  });

  it("ranks exact, prefix, and substring title matches ahead of lower scores", () => {
    const items = [
      { id: "substring", title: "My Alpha Notes" },
      { id: "exact", title: "Alpha" },
      { id: "prefix", title: "Alpha Guide" },
      { id: "miss", title: "Beta" },
    ];
    const ranked = rankMatches(items, "alpha", (item) => ({
      searchText: `${item.title} body`,
      scoreText: item.title,
      result: {
        id: item.id,
        kind: "artifact",
        title: item.title,
        subtitle: "subtitle",
        icon: FileText,
        action: () => undefined,
      },
    }));
    expect(ranked.map((result) => result.id)).toEqual([
      "exact",
      "prefix",
      "substring",
    ]);
  });

  it("emits domains in order, filters dismissed ideas and directories, and caps at 30", () => {
    const input = makePaletteInput({
      threads: [makeThread({ id: "t-share", title: "Share Thread" })],
      artifacts: [
        makeArtifact({ id: "art-share", title: "Share Artifact" }),
      ],
      goals: [makeGoal({ id: "goal-share", title: "Share Goal" })],
      feedPosts: [makeFeedPost({ id: "feed-share", title: "Share Feed" })],
      ideas: [
        makeIdea({ id: "idea-share", title: "Share Idea" }),
        makeIdea({
          id: "idea-dismissed",
          title: "Share Dismissed",
          status: "dismissed",
        }),
      ],
      systemFiles: [
        makeSystemFile({ name: "share.md", path: "notes/share.md" }),
        makeSystemFile({
          name: "share-dir",
          path: "share-dir",
          kind: "directory",
        }),
      ],
      memories: [makeMemory({ id: 9, content: "Share memory" })],
      routines: [makeRoutine({ id: "routine-share", name: "Share Routine" })],
    });
    const results = matchCommandPaletteDomains(
      input,
      "share",
      sortVisibleThreads(input.threads),
    );
    expect(results.map((result) => result.kind)).toEqual([
      "thread",
      "artifact",
      "goal",
      "feed",
      "idea",
      "system_file",
      "memory",
      "routine",
    ]);
    expect(results.map((result) => result.id)).toEqual([
      "thread-t-share",
      "artifact-art-share",
      "goal-goal-share",
      "feed-feed-share",
      "idea-idea-share",
      "system-file-notes/share.md",
      "memory-9",
      "routine-routine-share",
    ]);
    expect(results.some((result) => result.id === "idea-idea-dismissed")).toBe(
      false,
    );
    expect(
      results.some((result) => result.id === "system-file-share-dir"),
    ).toBe(false);

    const manyArtifacts = Array.from({ length: 35 }, (_, index) =>
      makeArtifact({
        id: `art-${index}`,
        title: `Share ${index}`,
        fileName: `share-${index}.md`,
      }),
    );
    const capped = matchCommandPaletteDomains(
      makePaletteInput({ artifacts: manyArtifacts }),
      "share",
      [],
    );
    expect(capped).toHaveLength(30);
    expect(capped[0]?.id).toBe("artifact-art-0");
  });
});

describe("Ticket 02 v30 Slice 3: command-palette-builders backward-compatible re-exports", () => {
  it("keeps public thread helpers and matchCommandPaletteDomains available from builders", async () => {
    const buildersModule = await import(
      "../src/lib/command-palette-builders"
    );
    const rankingModule = await import(
      "../src/lib/command-palette-ranking"
    );
    expect(buildersModule.resolveCommandPaletteThreadTitle).toBe(
      rankingModule.resolveCommandPaletteThreadTitle,
    );
    expect(buildersModule.sortVisibleThreads).toBe(
      rankingModule.sortVisibleThreads,
    );
    expect(buildersModule.buildThreadPaletteResult).toBe(
      rankingModule.buildThreadPaletteResult,
    );
    expect(buildersModule.matchCommandPaletteDomains).toBeTypeOf("function");
  });
});
