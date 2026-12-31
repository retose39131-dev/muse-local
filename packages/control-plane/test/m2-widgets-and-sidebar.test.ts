import { writeFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAT_WIDGET_HEIGHT,
  MAX_CHAT_WIDGET_HTML_BYTES,
  MAX_CHAT_WIDGET_HEIGHT,
  MIN_CHAT_WIDGET_HEIGHT,
  type ArtifactDto,
  type ArtifactMetadataUpdateRequest,
  type ChatWidgetListResponse,
  type ChatWidgetResponse,
  type RealtimeServerEvent,
} from "@muse/shared";
import {
  createMuseDbTool,
  MUSE_DB_ALLOWED_TABLES,
} from "../src/agent/muse-db-tool.js";
import { classifyToolNamespace } from "../src/agent/tool-namespaces.js";
import {
  AgentToolRegistry,
  ToolExecutionError,
  type AgentToolContext,
} from "../src/agent/tools.js";
import { ArtifactService } from "../src/artifacts/service.js";
import {
  createSidebarAgentTools,
  UI_SIDEBAR_TOOL_NAME,
  type SidebarArtifactsLike,
} from "../src/artifacts/sidebar-tools.js";
import { SpaceMetadataStore } from "../src/artifacts/space-metadata-store.js";
import type { SandboxClientLike, SandboxHealthOutcome } from "../src/sandbox/client.js";
import { openDatabase } from "../src/db/client.js";
import {
  artifacts as artifactsTable,
  owners as ownersTable,
  spaceDefinitions as spaceDefinitionsTable,
  spacesActions as spacesActionsTable,
  threads as threadsTable,
  vaultSecrets as vaultSecretsTable,
} from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import { apiError, type ApiErrorStatus, type MuseAppEnv } from "../src/http/context.js";
import { registerWidgetRoutes } from "../src/http/routes/widget-routes.js";
import { SentinelService } from "../src/sentinel/service.js";
import { ChatWidgetService } from "../src/widgets/service.js";
import {
  createWidgetAgentTools,
  WIDGET_TOOL_NAMES,
} from "../src/widgets/tools.js";
import { createTempDir } from "./helpers.js";

function makeToolContext(
  overrides: Partial<AgentToolContext> = {},
): AgentToolContext {
  return {
    runId: "run-m2-1",
    threadId: "main",
    toolCallId: "tc-m2-1",
    signal: new AbortController().signal,
    ...overrides,
  };
}

function makeSpaceDto(overrides: Partial<ArtifactDto> = {}): ArtifactDto {
  return {
    id: "space-1",
    title: "Daily Board",
    fileName: "daily-board.html",
    kind: "code",
    mimeType: "text/html",
    size: 512,
    threadId: "main",
    runId: "run-1",
    createdAt: "2026-12-31T00:00:00.000Z",
    ...overrides,
  };
}

describe("M2 Slice 1 — SpaceMetadataStore sortOrder & atomic reorder", () => {
  it("persists sortOrder across disk reload, clears on null, sanitizes corrupt values, and rejects invalid values", async () => {
    const temp = await createTempDir("m2-space-meta");
    try {
      const store = new SpaceMetadataStore(temp.dir);
      store.patch("space-1", { pinned: true, icon: "chart", sortOrder: 3 });

      const decorated = store.decorate(makeSpaceDto({ id: "space-1" }));
      expect(decorated.sortOrder).toBe(3);
      expect(decorated.pinned).toBe(true);
      expect(decorated.icon).toBe("chart");

      // Reload from disk verifies persistence.
      const reloaded = new SpaceMetadataStore(temp.dir);
      expect(reloaded.get("space-1")).toMatchObject({
        pinned: true,
        icon: "chart",
        sortOrder: 3,
      });
      expect(reloaded.decorate(makeSpaceDto({ id: "space-1" })).sortOrder).toBe(3);

      // Clearing sortOrder with null removes it from both memory and disk.
      reloaded.patch("space-1", { sortOrder: null });
      expect(reloaded.get("space-1")?.sortOrder).toBeUndefined();
      expect("sortOrder" in reloaded.decorate(makeSpaceDto({ id: "space-1" }))).toBe(false);
      const afterClear = new SpaceMetadataStore(temp.dir);
      expect(afterClear.get("space-1")?.sortOrder).toBeUndefined();

      // Setting sortOrder to 0 (falsy number) persists and decorates accurately.
      afterClear.patch("space-1", { sortOrder: 0 });
      expect(afterClear.decorate(makeSpaceDto({ id: "space-1" })).sortOrder).toBe(0);
      expect(new SpaceMetadataStore(temp.dir).get("space-1")?.sortOrder).toBe(0);

      // Rejects invalid sortOrder values in patch().
      for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 100_001]) {
        expect(() => afterClear.patch("space-1", { sortOrder: bad })).toThrow();
      }

      // Sanitizes corrupt sortOrder values when loading from disk.
      writeFileSync(
        path.join(temp.dir, "space-metadata.json"),
        JSON.stringify({
          "space-good": { pinned: true, sortOrder: 0 },
          "space-neg": { pinned: true, sortOrder: -5 },
          "space-float": { pinned: true, sortOrder: 2.5 },
          "space-huge": { pinned: true, sortOrder: 999_999 },
          "space-str": { pinned: true, sortOrder: "3" },
        }),
        "utf8",
      );
      const sanitized = new SpaceMetadataStore(temp.dir);
      expect(sanitized.get("space-good")?.sortOrder).toBe(0);
      expect(sanitized.get("space-neg")?.sortOrder).toBeUndefined();
      expect(sanitized.get("space-float")?.sortOrder).toBeUndefined();
      expect(sanitized.get("space-huge")?.sortOrder).toBeUndefined();
      expect(sanitized.get("space-str")?.sortOrder).toBeUndefined();
    } finally {
      await temp.cleanup();
    }
  });

  it("atomically writes sequential sortOrder values via reorder(), deduplicating IDs and preserving existing metadata", async () => {
    const temp = await createTempDir("m2-space-reorder");
    try {
      const store = new SpaceMetadataStore(temp.dir);
      store.patch("space-a", { pinned: true, icon: "rocket" });
      store.patch("space-b", { pinned: false, icon: "wallet" });

      store.reorder(["space-c", "space-a", "space-c", "  ", "space-b"]);

      const reloaded = new SpaceMetadataStore(temp.dir);
      expect(reloaded.get("space-c")).toMatchObject({ sortOrder: 0 });
      expect(reloaded.get("space-a")).toMatchObject({
        pinned: true,
        icon: "rocket",
        sortOrder: 1,
      });
      expect(reloaded.get("space-b")).toMatchObject({
        pinned: false,
        icon: "wallet",
        sortOrder: 2,
      });

      // Prototype-pollution safety: Object.prototype keys never collide with stored metadata.
      expect(reloaded.get("__proto__")).toBeNull();
      expect(reloaded.get("constructor")).toBeNull();
      expect(reloaded.get("toString")).toBeNull();
      expect(reloaded.decorate(makeSpaceDto({ id: "constructor" })).sortOrder).toBeUndefined();
    } finally {
      await temp.cleanup();
    }
  });
});

function createStoreBackedArtifacts(
  initial: ArtifactDto[],
  metadata: SpaceMetadataStore,
): {
  artifacts: SidebarArtifactsLike;
  updateCalls: Array<{ id: string; input: ArtifactMetadataUpdateRequest }>;
  reorderCalls: Array<string[]>;
} {
  const rows = new Map<string, ArtifactDto>(initial.map((item) => [item.id, { ...item }]));
  const updateCalls: Array<{ id: string; input: ArtifactMetadataUpdateRequest }> = [];
  const reorderCalls: Array<string[]> = [];

  const getRaw = (id: string): ArtifactDto => {
    const found = rows.get(id);
    if (!found) {
      throw new AppError(404, "ARTIFACT_NOT_FOUND", `Artifact ${id} was not found`);
    }
    return found;
  };

  const artifacts: SidebarArtifactsLike = {
    list: () => [...rows.values()].map((item) => metadata.decorate(item)),
    get: (id: string) => metadata.decorate(getRaw(id)),
    updateMetadata: (id: string, input: ArtifactMetadataUpdateRequest) => {
      updateCalls.push({ id, input });
      const current = getRaw(id);
      if (typeof input.title === "string" && input.title.trim()) {
        current.title = input.title.trim();
      }
      metadata.patch(id, {
        ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      });
      return metadata.decorate(current);
    },
    reorderSpaces: (orderedIds: readonly string[]) => {
      const unique = [...new Set(orderedIds.map((id) => id.trim()).filter(Boolean))];
      for (const id of unique) getRaw(id);
      reorderCalls.push(unique);
      metadata.reorder(unique);
      return unique.map((id) => metadata.decorate(getRaw(id)));
    },
  };

  return { artifacts, updateCalls, reorderCalls };
}

describe("M2 Slice 2 — ui_sidebar Agent Tool", () => {
  it("lists HTML Spaces sorted by (sortOrder ?? Infinity, createdAt desc), splits pinned/unpinned, and exposes Sentinel actions", async () => {
    const metadata = new SpaceMetadataStore();
    metadata.patch("sp-old-ordered", { pinned: true, sortOrder: 0, icon: "home" });
    metadata.patch("sp-unpinned", { pinned: false, icon: "book" });

    const { artifacts } = createStoreBackedArtifacts(
      [
        makeSpaceDto({
          id: "sp-old-ordered",
          title: "Alpha",
          createdAt: "2026-12-01T00:00:00.000Z",
          runtimeKind: "fullstack",
        }),
        makeSpaceDto({
          id: "sp-newer-unordered",
          title: "Gamma",
          createdAt: "2026-12-20T00:00:00.000Z",
        }),
        makeSpaceDto({
          id: "sp-older-unordered",
          title: "Beta",
          createdAt: "2026-12-10T00:00:00.000Z",
        }),
        makeSpaceDto({
          id: "sp-unpinned",
          title: "Archive Space",
          createdAt: "2026-12-25T00:00:00.000Z",
        }),
        {
          id: "doc-md",
          title: "Notes",
          fileName: "notes.md",
          kind: "markdown",
          mimeType: "text/markdown",
          size: 128,
          threadId: "main",
          runId: "run-1",
          createdAt: "2026-12-30T00:00:00.000Z",
        },
      ],
      metadata,
    );

    const tools = createSidebarAgentTools({ artifacts });
    const tool = tools.find((t) => t.name === UI_SIDEBAR_TOOL_NAME);
    expect(tool).toBeDefined();

    expect(tool!.buildAction({ action: "list" })).toEqual({
      kind: "tool",
      target: "artifact",
      method: "ui_sidebar",
      access: "read",
      params: { action: "list" },
    });
    expect(tool!.buildAction({ action: "pin", artifactId: "sp-unpinned" })).toEqual({
      kind: "tool",
      target: "artifact",
      method: "ui_sidebar",
      access: "write",
      params: { action: "pin", artifactId: "sp-unpinned" },
    });
    expect(tool!.describeStep?.({ action: "list" })).toBe("查看侧边栏空间");
    expect(tool!.describeStep?.({ action: "reorder", order: ["sp-old-ordered"] })).toBe(
      "调整侧边栏空间顺序",
    );

    const listed = (await tool!.execute({ action: "list" }, makeToolContext())) as {
      pinnedSpaces: Array<{
        id: string;
        title: string;
        icon: string | null;
        pinned: boolean;
        sortOrder: number | null;
        runtimeKind: string;
      }>;
      unpinnedSpaces: Array<{ id: string; pinned: boolean }>;
    };

    expect(listed.pinnedSpaces.map((s) => s.id)).toEqual([
      "sp-old-ordered",
      "sp-newer-unordered",
      "sp-older-unordered",
    ]);
    expect(listed.pinnedSpaces[0]).toEqual({
      id: "sp-old-ordered",
      title: "Alpha",
      icon: "home",
      pinned: true,
      sortOrder: 0,
      runtimeKind: "fullstack",
    });
    expect(listed.pinnedSpaces[1]).toEqual({
      id: "sp-newer-unordered",
      title: "Gamma",
      icon: null,
      pinned: true,
      sortOrder: null,
      runtimeKind: "static",
    });
    expect(listed.unpinnedSpaces.map((s) => s.id)).toEqual(["sp-unpinned"]);
  });

  it("supports pin, unpin, set_icon (including null clear), rename, and deterministic reorder preserving pinned state", async () => {
    const metadata = new SpaceMetadataStore();
    metadata.patch("sp-a", { pinned: true });
    metadata.patch("sp-b", { pinned: true });
    metadata.patch("sp-c", { pinned: true });
    metadata.patch("sp-d", { pinned: false });

    const { artifacts, updateCalls, reorderCalls } = createStoreBackedArtifacts(
      [
        makeSpaceDto({ id: "sp-a", title: "Space A", createdAt: "2026-12-01T00:00:00.000Z" }),
        makeSpaceDto({ id: "sp-b", title: "Space B", createdAt: "2026-12-02T00:00:00.000Z" }),
        makeSpaceDto({ id: "sp-c", title: "Space C", createdAt: "2026-12-03T00:00:00.000Z" }),
        makeSpaceDto({ id: "sp-d", title: "Space D", createdAt: "2026-12-04T00:00:00.000Z" }),
      ],
      metadata,
    );

    const [tool] = createSidebarAgentTools(artifacts);
    const ctx = makeToolContext();

    // pin & unpin
    await tool!.execute({ action: "pin", id: "sp-d" }, ctx);
    expect(artifacts.get("sp-d").pinned).toBe(true);
    await tool!.execute({ action: "unpin", artifactId: "sp-d" }, ctx);
    expect(artifacts.get("sp-d").pinned).toBe(false);

    // set_icon & clear icon with null
    await tool!.execute({ action: "set_icon", artifactId: "sp-a", icon: "sparkles" }, ctx);
    expect(artifacts.get("sp-a").icon).toBe("sparkles");
    await tool!.execute({ action: "set_icon", artifactId: "sp-a", icon: null }, ctx);
    expect(artifacts.get("sp-a").icon).toBeUndefined();

    // rename
    await tool!.execute({ action: "rename", artifactId: "sp-b", title: "Habit Board" }, ctx);
    expect(artifacts.get("sp-b").title).toBe("Habit Board");

    // reorder partial pinned subset with duplicate ID -> uses atomic reorderSpaces once, preserving pinned state
    updateCalls.length = 0;
    reorderCalls.length = 0;
    const reordered = (await tool!.execute(
      { action: "reorder", order: ["sp-a", "sp-c", "sp-a"] },
      ctx,
    )) as { order: string[] };
    expect(reordered.order).toEqual(["sp-a", "sp-c", "sp-b"]);
    expect(reorderCalls).toEqual([["sp-a", "sp-c", "sp-b"]]);
    expect(updateCalls).toEqual([]);
    expect(artifacts.get("sp-a").sortOrder).toBe(0);
    expect(artifacts.get("sp-c").sortOrder).toBe(1);
    expect(artifacts.get("sp-b").sortOrder).toBe(2);
    expect(artifacts.get("sp-d").pinned).toBe(false);
    expect(artifacts.get("sp-d").sortOrder).toBeUndefined();
  });

  it("rejects non-HTML Documents and unknown Space IDs without partial mutations", async () => {
    const metadata = new SpaceMetadataStore();
    const { artifacts, updateCalls, reorderCalls } = createStoreBackedArtifacts(
      [
        makeSpaceDto({ id: "sp-html", title: "Valid Space", fileName: "app.html" }),
        {
          id: "doc-md",
          title: "Meeting Notes",
          fileName: "notes.md",
          kind: "markdown",
          mimeType: "text/markdown",
          size: 42,
          threadId: "main",
          runId: "run-1",
          createdAt: "2026-12-30T00:00:00.000Z",
        },
      ],
      metadata,
    );

    const [tool] = createSidebarAgentTools(artifacts);
    const ctx = makeToolContext();

    for (const payload of [
      { action: "pin", artifactId: "doc-md" },
      { action: "unpin", artifactId: "doc-md" },
      { action: "set_icon", artifactId: "doc-md", icon: "chart" },
      { action: "rename", artifactId: "doc-md", title: "Nope" },
      { action: "reorder", order: ["sp-html", "doc-md"] },
      { action: "pin", artifactId: "missing-id" },
      { action: "reorder", order: ["sp-html", "missing-id"] },
      { action: "reorder", order: [] },
      { action: "set_icon", artifactId: "sp-html" },
      { action: "rename", artifactId: "sp-html" },
    ]) {
      await expect(tool!.execute(payload, ctx), JSON.stringify(payload)).rejects.toThrow(
        ToolExecutionError,
      );
    }

    // No partial mutation occurred when reorder rejected at index 1.
    expect(updateCalls).toHaveLength(0);
    expect(artifacts.get("sp-html").sortOrder).toBeUndefined();
  });

  it("uses ArtifactService.reorderSpaces atomically with a single WS broadcast instead of N broadcasts", async () => {
    const temp = await createTempDir("m2-sidebar-atomic-reorder");
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    try {
      handle.db
        .insert(threadsTable)
        .values({ id: "main", kind: "main", title: "Main", createdAt: now, updatedAt: now })
        .run();
      for (const [id, title] of [
        ["sp-1", "One"],
        ["sp-2", "Two"],
        ["sp-3", "Three"],
      ] as const) {
        handle.db
          .insert(artifactsTable)
          .values({
            id,
            title,
            fileName: `${id}.html`,
            storagePath: id,
            kind: "code",
            mimeType: "text/html",
            size: 100,
            threadId: "main",
            runId: "run-1",
            createdAt: now,
          })
          .run();
      }
      const events: RealtimeServerEvent[] = [];
      const noopSandbox: SandboxClientLike = {
        isConfigured: () => false,
        health: async (): Promise<SandboxHealthOutcome> => ({ ok: false, reason: "noop" }),
        readFile: async () => { throw new Error("unused"); },
        writeFile: async () => { throw new Error("unused"); },
        writeFileBytes: async () => { throw new Error("unused"); },
        listDirectory: async () => { throw new Error("unused"); },
        runShell: async () => { throw new Error("unused"); },
        publishArtifact: async () => { throw new Error("unused"); },
        readArtifact: async () => { throw new Error("unused"); },
        deleteArtifact: async () => { throw new Error("unused"); },
        resetWorkspace: async () => { throw new Error("unused"); },
      };
      const service = new ArtifactService({
        db: handle.db,
        sandboxClient: noopSandbox,
        realtime: { broadcast: (evt) => events.push(evt) } as never,
        dataDir: temp.dir,
      });

      const [tool] = createSidebarAgentTools(service);
      const res = (await tool!.execute(
        { action: "reorder", order: ["sp-3", "sp-1", "sp-2"] },
        makeToolContext(),
      )) as { order: string[]; spaces: Array<{ id: string; sortOrder: number | null }> };

      expect(res.order).toEqual(["sp-3", "sp-1", "sp-2"]);
      expect(res.spaces.map((s) => [s.id, s.sortOrder])).toEqual([
        ["sp-3", 0],
        ["sp-1", 1],
        ["sp-2", 2],
      ]);
      // Single atomic WS broadcast instead of 3 individual broadcasts!
      expect(events.filter((e) => e.type === "artifact.updated")).toHaveLength(1);
    } finally {
      handle.close();
      await temp.cleanup();
    }
  });
});

describe("M2 Slice 3 — ChatWidgetService persistence, validation, cascade & realtime", () => {
  function createWidgetFixture() {
    const handle = openDatabase({ dbPath: ":memory:" });
    let tick = 1_767_225_600_000;
    handle.db
      .insert(threadsTable)
      .values([
        { id: "main", kind: "main", title: "Main Chat", createdAt: tick, updatedAt: tick },
        { id: "side-1", kind: "side", title: "Side 1", createdAt: tick, updatedAt: tick },
      ])
      .run();
    const events: RealtimeServerEvent[] = [];
    const widgets = new ChatWidgetService({
      db: handle.db,
      realtime: { broadcast: (event) => events.push(event) },
      clock: () => new Date(tick),
    });
    return {
      handle,
      widgets,
      events,
      advanceMs: (ms: number) => {
        tick += ms;
      },
    };
  }

  it("creates, lists in chronological order, filters by threadId/runId, clamps height, broadcasts realtime events, and deletes", () => {
    const { handle, widgets, events, advanceMs } = createWidgetFixture();
    try {
      const w1 = widgets.create({
        threadId: "main",
        runId: "run-1",
        messageId: 7,
        title: "  Budget Chart  ",
        html: "<div>Chart</div>",
        height: 40, // clamped to MIN_CHAT_WIDGET_HEIGHT (120)
        caption: "  Monthly summary  ",
      });
      advanceMs(1_000);
      const w2 = widgets.create({
        threadId: "main",
        runId: "run-2",
        title: "Tall Widget",
        html: "<div>Tall</div>",
        height: 9_999, // clamped to MAX_CHAT_WIDGET_HEIGHT (720)
        caption: "   ",
      });
      advanceMs(1_000);
      const w3 = widgets.create({
        threadId: "side-1",
        title: "Default Height Widget",
        html: "<p>Side</p>",
      });

      expect(w1).toMatchObject({
        threadId: "main",
        runId: "run-1",
        messageId: 7,
        title: "Budget Chart",
        caption: "Monthly summary",
        html: "<div>Chart</div>",
        height: MIN_CHAT_WIDGET_HEIGHT,
        kind: "html",
      });
      expect(w2.height).toBe(MAX_CHAT_WIDGET_HEIGHT);
      expect(w2.caption).toBeNull();
      expect(w3.height).toBe(DEFAULT_CHAT_WIDGET_HEIGHT);
      expect(w3.runId).toBeNull();

      expect(widgets.get(w1.id)).toEqual(w1);
      expect(widgets.list().map((w) => w.id)).toEqual([w1.id, w2.id, w3.id]);
      expect(widgets.list({ threadId: "main" }).map((w) => w.id)).toEqual([w1.id, w2.id]);
      expect(widgets.list({ runId: "run-2" }).map((w) => w.id)).toEqual([w2.id]);
      expect(widgets.list({ threadId: "main", runId: "run-1" }).map((w) => w.id)).toEqual([w1.id]);

      expect(events).toHaveLength(3);
      expect(events[0]).toEqual({ type: "widget.created", threadId: "main", widget: w1 });

      widgets.delete(w1.id);
      expect(events[3]).toEqual({
        type: "widget.deleted",
        threadId: "main",
        widgetId: w1.id,
      });
      expect(() => widgets.get(w1.id)).toThrowError(AppError);
      expect(() => widgets.get(w1.id)).toThrow(/WIDGET_NOT_FOUND|was not found/);
      expect(() => widgets.delete(w1.id)).toThrowError(AppError);
    } finally {
      handle.close();
    }
  });

  it("enforces thread existence, title/caption bounds, 512KB UTF-8 HTML byte limit, and ON DELETE CASCADE on thread deletion", () => {
    const { handle, widgets } = createWidgetFixture();
    try {
      expect(() =>
        widgets.create({ threadId: "missing-thread", title: "X", html: "<p>x</p>" }),
      ).toThrowError(
        expect.objectContaining({ status: 404, code: "THREAD_NOT_FOUND" }),
      );

      expect(() =>
        widgets.create({ threadId: "main", title: "   ", html: "<p>x</p>" }),
      ).toThrowError(expect.objectContaining({ status: 400 }));
      expect(() =>
        widgets.create({ threadId: "main", title: "a".repeat(161), html: "<p>x</p>" }),
      ).toThrowError(expect.objectContaining({ status: 400 }));
      expect(() =>
        widgets.create({ threadId: "main", title: "Ok", html: "   " }),
      ).toThrowError(expect.objectContaining({ status: 400 }));
      expect(() =>
        widgets.create({
          threadId: "main",
          title: "Ok",
          html: "<p>ok</p>",
          caption: "c".repeat(401),
        }),
      ).toThrowError(expect.objectContaining({ status: 400 }));

      // ASCII over 512 KB rejected.
      expect(() =>
        widgets.create({
          threadId: "main",
          title: "Too Big ASCII",
          html: "a".repeat(MAX_CHAT_WIDGET_HTML_BYTES + 1),
        }),
      ).toThrowError(expect.objectContaining({ status: 413, code: "WIDGET_HTML_TOO_LARGE" }));

      // Multi-byte UTF-8 (3 bytes per CJK char) over 512 KB rejected even when char count < 512K.
      expect(() =>
        widgets.create({
          threadId: "main",
          title: "Too Big UTF-8",
          html: "中".repeat(Math.floor(MAX_CHAT_WIDGET_HTML_BYTES / 3) + 1),
        }),
      ).toThrowError(expect.objectContaining({ status: 413, code: "WIDGET_HTML_TOO_LARGE" }));

      // Thread deletion cascades to chat_widgets rows.
      const created = widgets.create({
        threadId: "side-1",
        title: "Cascade Test",
        html: "<div>Bye</div>",
      });
      expect(widgets.list({ threadId: "side-1" })).toHaveLength(1);
      handle.db.delete(threadsTable).where(eq(threadsTable.id, "side-1")).run();
      expect(widgets.list({ threadId: "side-1" })).toEqual([]);
      expect(() => widgets.get(created.id)).toThrowError(
        expect.objectContaining({ status: 404, code: "WIDGET_NOT_FOUND" }),
      );
    } finally {
      handle.close();
    }
  });
});

describe("M2 Slice 4a — Widget Agent Tools (widget_create_html_widget, create_html_widget, widget_delete)", () => {
  it("creates widgets via primary and alias tools, deletes via widget_delete, enforces Sentinel actions, and wraps errors", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    try {
      handle.db
        .insert(threadsTable)
        .values({ id: "main", kind: "main", title: "Main Chat", createdAt: now, updatedAt: now })
        .run();
      const events: RealtimeServerEvent[] = [];
      const widgets = new ChatWidgetService({
        db: handle.db,
        realtime: { broadcast: (event) => events.push(event) },
        clock: () => new Date(now),
      });
      const tools = createWidgetAgentTools(widgets);
      const byName = new Map(tools.map((t) => [t.name, t]));

      expect([...byName.keys()]).toEqual([
        WIDGET_TOOL_NAMES.createHtml,
        WIDGET_TOOL_NAMES.createHtmlAlias,
        WIDGET_TOOL_NAMES.delete,
      ]);

      const createTool = byName.get("widget_create_html_widget")!;
      const aliasTool = byName.get("create_html_widget")!;
      const deleteTool = byName.get("widget_delete")!;

      const sentinel = new SentinelService(handle.db, { clock: () => new Date(now) });
      for (const [tool, method] of [
        [createTool, "widget_create_html_widget"],
        [aliasTool, "widget_create_html_widget"],
        [deleteTool, "widget_delete"],
      ] as const) {
        const action = tool.buildAction({ title: "Chart" });
        expect(action).toEqual({
          kind: "tool",
          target: "artifact",
          method,
          access: "write",
          params: { title: "Chart" },
        });
        expect(sentinel.evaluate(action).effect).toBe("allow");
      }

      expect(createTool.describeStep?.({ title: "支出趋势图" })).toBe(
        "创建行内组件「支出趋势图」",
      );

      const ctx = makeToolContext({ threadId: "main", runId: "run-widget-1" });
      const created = (await createTool.execute(
        {
          title: "支出趋势图",
          html: "<div>SVG chart</div>",
          height: 280,
          caption: "最近 30 天",
        },
        ctx,
      )) as {
        widget: { id: string; threadId: string; runId: string | null; caption: string | null };
        id: string;
        title: string;
        height: number;
        summary: string;
      };

      expect(created.id).toBe(created.widget.id);
      expect(created.title).toBe("支出趋势图");
      expect(created.height).toBe(280);
      expect(created.widget.threadId).toBe("main");
      expect(created.widget.runId).toBe("run-widget-1");
      expect(created.widget.caption).toBe("最近 30 天");
      expect(created.summary).toContain("支出趋势图");

      const createdViaAlias = (await aliasTool.execute(
        {
          title: "KPI Card",
          html: "<section>42</section>",
        },
        ctx,
      )) as { id: string; height: number };
      expect(createdViaAlias.height).toBe(DEFAULT_CHAT_WIDGET_HEIGHT);
      expect(widgets.list({ threadId: "main" })).toHaveLength(2);

      const deleted = (await deleteTool.execute(
        { widgetId: created.id },
        ctx,
      )) as { deleted: boolean; widgetId: string };
      expect(deleted).toMatchObject({ deleted: true, widgetId: created.id });
      expect(widgets.list({ threadId: "main" })).toHaveLength(1);

      // Missing ID and unknown widget produce ToolExecutionError
      await expect(deleteTool.execute({}, ctx)).rejects.toThrow(ToolExecutionError);
      await expect(deleteTool.execute({ id: "non-existent" }, ctx)).rejects.toThrow(
        ToolExecutionError,
      );
      await expect(
        createTool.execute({ title: "", html: "<div>x</div>" }, ctx),
      ).rejects.toThrow(ToolExecutionError);
      await expect(
        createTool.execute(
          { title: "Huge", html: "x".repeat(MAX_CHAT_WIDGET_HTML_BYTES + 1) },
          ctx,
        ),
      ).rejects.toThrow(ToolExecutionError);
      expect(events.map((e) => e.type)).toEqual([
        "widget.created",
        "widget.created",
        "widget.deleted",
      ]);
    } finally {
      handle.close();
    }
  });
});

describe("M2 Slice 4b — Widget HTTP Routes (/api/threads/:threadId/widgets, /api/widgets/:widgetId)", () => {
  it("lists thread widgets, fetches single widget, deletes with 204, maps 404 errors, and sets Cache-Control: no-store", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    try {
      handle.db
        .insert(threadsTable)
        .values([
          { id: "main", kind: "main", title: "Main Chat", createdAt: now, updatedAt: now },
          { id: "side-2", kind: "side", title: "Side 2", createdAt: now, updatedAt: now },
        ])
        .run();
      const widgets = new ChatWidgetService({
        db: handle.db,
        clock: () => new Date(now),
      });
      const w1 = widgets.create({
        threadId: "main",
        runId: "run-1",
        title: "Summary Table",
        html: "<table><tr><td>1</td></tr></table>",
      });
      const w2 = widgets.create({
        threadId: "side-2",
        title: "Other Thread Widget",
        html: "<div>Other</div>",
      });

      const app = new Hono<MuseAppEnv>();
      app.onError((error, c) => {
        if (error instanceof AppError) {
          return apiError(c, error.status as ApiErrorStatus, error.code, error.message);
        }
        return apiError(c, 500, "INTERNAL_ERROR", "Internal error");
      });
      registerWidgetRoutes(app, { widgets });

      const listRes = await app.request("/api/threads/main/widgets");
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      const listJson = (await listRes.json()) as ChatWidgetListResponse;
      expect(listJson.widgets).toEqual([w1]);

      const filteredRes = await app.request("/api/threads/main/widgets?runId=run-other");
      expect(filteredRes.status).toBe(200);
      expect(filteredRes.headers.get("cache-control")).toBe("no-store");
      expect(((await filteredRes.json()) as ChatWidgetListResponse).widgets).toEqual([]);

      const getRes = await app.request(`/api/widgets/${w2.id}`);
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("cache-control")).toBe("no-store");
      const getJson = (await getRes.json()) as ChatWidgetResponse;
      expect(getJson.widget).toEqual(w2);

      const delRes = await app.request(`/api/widgets/${w1.id}`, {
        method: "DELETE",
      });
      expect(delRes.status).toBe(204);
      expect(delRes.headers.get("cache-control")).toBe("no-store");

      const afterList = (await (
        await app.request("/api/threads/main/widgets")
      ).json()) as ChatWidgetListResponse;
      expect(afterList.widgets).toEqual([]);

      const missingGet = await app.request(`/api/widgets/${w1.id}`);
      expect(missingGet.status).toBe(404);
      expect(missingGet.headers.get("cache-control")).toBe("no-store");
      expect(await missingGet.json()).toMatchObject({
        error: { code: "WIDGET_NOT_FOUND" },
      });

      const missingDel = await app.request(`/api/widgets/${w1.id}`, {
        method: "DELETE",
      });
      expect(missingDel.status).toBe(404);
      expect(missingDel.headers.get("cache-control")).toBe("no-store");
    } finally {
      handle.close();
    }
  });
});

describe("M2 Slice 5 — muse_db M2 allowlist & tool namespace classification", () => {
  it("allows muse_db to query space_definitions, spaces_actions, and chat_widgets while still blocking vault_secrets and owners", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = 1_767_225_600_000;
    try {
      expect(MUSE_DB_ALLOWED_TABLES.has("space_definitions")).toBe(true);
      expect(MUSE_DB_ALLOWED_TABLES.has("spaces_actions")).toBe(true);
      expect(MUSE_DB_ALLOWED_TABLES.has("chat_widgets")).toBe(true);

      handle.db
        .insert(ownersTable)
        .values({ id: 1, passwordHash: "hash", createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(vaultSecretsTable)
        .values({
          scope: "provider",
          name: "anthropic",
          ciphertext: "cipher",
          iv: "iv",
          authTag: "tag",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(threadsTable)
        .values({ id: "main", kind: "main", title: "Main Chat", createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(artifactsTable)
        .values({
          id: "art-fs-1",
          title: "CRM Space",
          fileName: "crm.html",
          storagePath: "art-fs-1",
          kind: "code",
          mimeType: "text/html",
          size: 1024,
          threadId: "main",
          runId: "run-1",
          createdAt: now,
        })
        .run();
      handle.db
        .insert(spaceDefinitionsTable)
        .values({
          artifactId: "art-fs-1",
          runtimeKind: "fullstack",
          actionsJson: JSON.stringify([{ name: "addLead", description: "Add a lead" }]),
          schemaSql: "CREATE TABLE leads (id INTEGER PRIMARY KEY, name TEXT);",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(spacesActionsTable)
        .values({
          id: "inv-1",
          artifactId: "art-fs-1",
          action: "addLead",
          caller: "space_ui",
          runId: null,
          threadId: "main",
          inputJson: JSON.stringify({ name: "Ada" }),
          resultJson: JSON.stringify({ ok: true }),
          status: "ok",
          durationMs: 12,
          createdAt: now,
        })
        .run();

      const widgets = new ChatWidgetService({
        db: handle.db,
        clock: () => new Date(now),
      });
      const widget = widgets.create({
        threadId: "main",
        runId: "run-1",
        title: "Lead Funnel",
        html: "<div>Funnel</div>",
      });

      const dbTool = createMuseDbTool(handle.sqlite);
      const ctx = makeToolContext();

      const defRows = (await dbTool.execute(
        { sql: "SELECT artifact_id, runtime_kind FROM space_definitions" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(defRows.rows).toEqual([
        { artifact_id: "art-fs-1", runtime_kind: "fullstack" },
      ]);

      const actionRows = (await dbTool.execute(
        { sql: "SELECT id, artifact_id, action, caller, status FROM spaces_actions" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(actionRows.rows).toEqual([
        {
          id: "inv-1",
          artifact_id: "art-fs-1",
          action: "addLead",
          caller: "space_ui",
          status: "ok",
        },
      ]);

      const widgetRows = (await dbTool.execute(
        { sql: "SELECT id, thread_id, title, height FROM chat_widgets" },
        ctx,
      )) as { rows: Array<Record<string, unknown>> };
      expect(widgetRows.rows).toEqual([
        {
          id: widget.id,
          thread_id: "main",
          title: "Lead Funnel",
          height: DEFAULT_CHAT_WIDGET_HEIGHT,
        },
      ]);

      await expect(
        dbTool.execute({ sql: "SELECT * FROM vault_secrets" }, ctx),
      ).rejects.toThrow(ToolExecutionError);
      await expect(
        dbTool.execute({ sql: "SELECT * FROM owners" }, ctx),
      ).rejects.toThrow(ToolExecutionError);
    } finally {
      handle.close();
    }
  });

  it("classifies all M2 fullstack Space, widget, and sidebar tools into artifacts while preserving mcp precedence", () => {
    const m2ArtifactTools = [
      "create_fullstack_space",
      "artifact_create_web_fullstack",
      "invoke_space_action",
      "artifact_invoke_action",
      "list_space_actions",
      "artifact_list_actions",
      "widget_create_html_widget",
      "create_html_widget",
      "widget_delete",
      "ui_sidebar",
    ];
    for (const toolName of m2ArtifactTools) {
      expect(classifyToolNamespace(toolName), toolName).toBe("artifacts");
    }
    expect(classifyToolNamespace("mcp_custom_widget_create")).toBe("mcp");

    // Verify all newly created tools register cleanly and generate valid JSON Schemas for LLMs.
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const widgets = new ChatWidgetService({ db: handle.db });
      const { artifacts } = createStoreBackedArtifacts([], new SpaceMetadataStore());
      const registry = new AgentToolRegistry([
        ...createSidebarAgentTools(artifacts),
        ...createWidgetAgentTools(widgets),
      ]);
      const descriptors = registry.descriptors();
      expect(descriptors.map((d) => d.name)).toEqual([
        "ui_sidebar",
        "widget_create_html_widget",
        "create_html_widget",
        "widget_delete",
      ]);
      for (const descriptor of descriptors) {
        expect(descriptor.inputSchema, descriptor.name).toBeDefined();
      }
      const sentinel = new SentinelService(handle.db, { clock: () => new Date() });
      const sidebarTool = registry.get("ui_sidebar")!;
      expect(sentinel.evaluate(sidebarTool.buildAction({ action: "list" })).effect).toBe("allow");
      expect(sentinel.evaluate(sidebarTool.buildAction({ action: "reorder", order: ["a"] })).effect).toBe("allow");
    } finally {
      handle.close();
    }
  });
});
