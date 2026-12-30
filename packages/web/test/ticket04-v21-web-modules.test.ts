import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  SystemFileContentResponse,
  SystemFileEntryDto,
} from "@muse/shared";
import {
  buildFileQueryRelativeUrl,
  extractNavigateMessageDeepLink,
  hasFileQueryParam,
  LEGACY_SETTINGS_TABS,
  parseInitialShellNavigation,
  resolveShellDeepLink,
} from "../src/lib/shell-routes";
import { useShellNavigation } from "../src/hooks/use-shell-navigation";
import type { ThreadsController } from "../src/hooks/use-threads";
import { setCurrentLocale } from "../src/lib/i18n";
import {
  canDeleteSystemFileTarget as extractedCanDeleteSystemFileTarget,
  isEditableSystemFile as extractedIsEditableSystemFile,
  mapSandboxEntriesToSystemFiles as extractedMapSandboxEntries,
  sortEntries as extractedSortEntries,
  validateNewSystemFileName as extractedValidateNewSystemFileName,
} from "../src/lib/system-file-helpers";
import {
  canDeleteSystemFileTarget,
  isEditableSystemFile,
  mapSandboxEntriesToSystemFiles,
  sortEntries,
  useSystemFileMutations,
  validateNewSystemFileName,
} from "../src/hooks/use-system-file-mutations";

function makeThreads(
  overrides: Partial<ThreadsController> = {},
): ThreadsController {
  const base: ThreadsController = {
    threads: [
      {
        id: "main",
        kind: "main",
        title: "Main Chat",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        lastReadAt: null,
        unreadCount: 0,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
      {
        id: "t-2",
        kind: "side",
        title: "Side Chat",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        lastReadAt: null,
        unreadCount: 0,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ],
    loading: false,
    error: null,
    refresh: vi.fn(async () => undefined),
    createSideThread: vi.fn(async () => null),
    updateThread: vi.fn(async () => null),
    markRead: vi.fn(async () => null),
    deleteThread: vi.fn(async () => true),
  };
  return {
    ...base,
    ...overrides,
  };
}

const SAMPLE_ARTIFACT: ArtifactDto = {
  id: "art-1",
  title: "Q1 Plan",
  fileName: "q1.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 128,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-29T00:00:00.000Z",
};

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  vi.restoreAllMocks();
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("Ticket 04 v21 shell-routes pure helpers", () => {
  it("exposes legacy settings tab mappings and resolves deep links consistently", () => {
    expect(LEGACY_SETTINGS_TABS).toMatchObject({
      settings: "general",
      usage: "general",
      connectors: "connectors",
      memory: "data",
      routines: "notifications",
      sentinel: "permissions",
      permissions: "permissions",
    });

    expect(resolveShellDeepLink("/?file=/SOUL.md", "http://localhost")).toEqual({
      view: null,
      settingsTab: null,
      threadId: null,
      file: "SOUL.md",
    });
    expect(resolveShellDeepLink("/library", "http://localhost")).toEqual({
      view: "library",
      settingsTab: null,
      threadId: null,
      file: null,
    });
    expect(resolveShellDeepLink("/threads/t-2", "http://localhost")).toEqual({
      view: "main",
      settingsTab: null,
      threadId: "t-2",
      file: null,
    });
    expect(resolveShellDeepLink("/?thread=t-9", "http://localhost")).toEqual({
      view: "main",
      settingsTab: null,
      threadId: "t-9",
      file: null,
    });
    expect(resolveShellDeepLink("/sentinel?approval=a1", "http://localhost")).toEqual({
      view: null,
      settingsTab: "permissions",
      threadId: null,
      file: null,
    });
    expect(resolveShellDeepLink("/?approval=a1", "http://localhost")).toEqual({
      view: null,
      settingsTab: "permissions",
      threadId: null,
      file: null,
    });
    expect(resolveShellDeepLink("http://[::1", "not-a-url")).toEqual({
      view: null,
      settingsTab: null,
      threadId: null,
      file: null,
    });
  });

  it("parses initial navigation with file precedence over view and default main thread", () => {
    expect(parseInitialShellNavigation("/", "http://localhost")).toEqual({
      view: "main",
      settingsTab: null,
      threadId: "main",
      file: null,
    });
    expect(parseInitialShellNavigation("/?file=SOUL.md", "http://localhost")).toEqual({
      view: "library",
      settingsTab: null,
      threadId: "main",
      file: "SOUL.md",
    });
    expect(parseInitialShellNavigation("/threads/t-1", "http://localhost")).toEqual({
      view: "main",
      settingsTab: null,
      threadId: "t-1",
      file: null,
    });
    expect(
      parseInitialShellNavigation("/sentinel?approval=a1", "http://localhost"),
    ).toEqual({
      view: "main",
      settingsTab: "permissions",
      threadId: "main",
      file: null,
    });
    expect(parseInitialShellNavigation("/library", "http://localhost")).toEqual({
      view: "library",
      settingsTab: null,
      threadId: "main",
      file: null,
    });
  });

  it("builds and inspects file query URLs while preserving unrelated params and hash", () => {
    expect(
      buildFileQueryRelativeUrl("http://localhost/library?foo=1#top", "notes/a.md"),
    ).toBe("/library?foo=1&file=notes%2Fa.md#top");
    expect(
      buildFileQueryRelativeUrl(
        "http://localhost/library?foo=1&file=old.md#top",
        "new.md",
      ),
    ).toBe("/library?foo=1&file=new.md#top");
    expect(
      buildFileQueryRelativeUrl(
        "http://localhost/library?foo=1&file=old.md#top",
        null,
      ),
    ).toBe("/library?foo=1#top");
    expect(hasFileQueryParam("http://localhost/library?file=SOUL.md")).toBe(true);
    expect(hasFileQueryParam("http://localhost/library?foo=1")).toBe(false);
    expect(hasFileQueryParam("://broken")).toBe(false);
  });

  it("extracts deepLink only from valid muse.navigate messages", () => {
    expect(
      extractNavigateMessageDeepLink({
        type: "muse.navigate",
        deepLink: "/routines",
      }),
    ).toBe("/routines");
    expect(
      extractNavigateMessageDeepLink({ type: "other", deepLink: "/routines" }),
    ).toBeNull();
    expect(
      extractNavigateMessageDeepLink({ type: "muse.navigate", deepLink: 42 }),
    ).toBeNull();
    expect(extractNavigateMessageDeepLink(null)).toBeNull();
    expect(extractNavigateMessageDeepLink("muse.navigate")).toBeNull();
  });
});

describe("Ticket 04 v21 useShellNavigation behavior", () => {
  it("hydrates from file query, navigates system files, handles deep links, and cleans listeners", () => {
    window.history.replaceState({}, "", "/?file=SOUL.md");
    const onCloseAssistant = vi.fn();
    const onCloseMobileSidebar = vi.fn();
    const threads = makeThreads();

    const { result, unmount } = renderHook(() =>
      useShellNavigation({ threads, onCloseAssistant, onCloseMobileSidebar }),
    );

    expect(result.current.activeView).toBe("library");
    expect(result.current.libraryFilter).toBe("system");
    expect(result.current.systemFileOpen).toBe(true);
    expect(result.current.pendingSystemFile).toBe("SOUL.md");

    act(() => {
      expect(result.current.navigateToSystemFile("   ")).toBe(false);
      expect(result.current.navigateToSystemFile("/notes/plan.md")).toBe(true);
    });
    expect(result.current.activeView).toBe("library");
    expect(result.current.libraryFilter).toBe("system");
    expect(result.current.pendingSystemFile).toBe("notes/plan.md");
    expect(window.location.search).toBe("?file=notes%2Fplan.md");
    expect(onCloseAssistant).toHaveBeenCalled();
    expect(onCloseMobileSidebar).toHaveBeenCalled();

    act(() => {
      result.current.applyDeepLink("/routines");
    });
    expect(result.current.settingsOpen).toBe(true);
    expect(result.current.settingsTab).toBe("notifications");
    expect(window.location.search).toBe("");

    // Cross-origin postMessage must be ignored to prevent navigation hijacking
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://evil.example",
          data: { type: "muse.navigate", deepLink: "/?file=SOUL.md" },
        }),
      );
    });
    expect(result.current.settingsOpen).toBe(true);
    expect(result.current.pendingSystemFile).toBeNull();
    expect(window.location.search).toBe("");

    // Same-origin postMessage applies deep link navigation
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: { type: "muse.navigate", deepLink: "/threads/t-2" },
        }),
      );
    });
    expect(result.current.activeThreadId).toBe("t-2");
    expect(result.current.activeView).toBe("main");

    act(() => {
      window.history.replaceState({}, "", "/?file=HEARTBEAT.md");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.activeView).toBe("library");
    expect(result.current.pendingSystemFile).toBe("HEARTBEAT.md");

    const closedHandler = vi.fn();
    window.addEventListener("muse-settings-closed", closedHandler);
    act(() => {
      result.current.closeSettings();
    });
    expect(result.current.settingsOpen).toBe(false);
    expect(closedHandler).toHaveBeenCalledTimes(1);
    window.removeEventListener("muse-settings-closed", closedHandler);

    act(() => {
      result.current.openArtifactFromPalette(SAMPLE_ARTIFACT);
    });
    expect(result.current.pendingArtifact).toEqual(SAMPLE_ARTIFACT);
    expect(result.current.activeView).toBe("library");
    expect(result.current.libraryFilter).toBe("documents");
    expect(window.location.search).toBe("");

    act(() => {
      result.current.sendPrompt("Summarize Q1", "t-2");
    });
    expect(result.current.activeView).toBe("main");
    expect(result.current.activeThreadId).toBe("t-2");
    expect(result.current.pendingSend?.threadId).toBe("t-2");
    expect(result.current.pendingSend?.text).toBe("Summarize Q1");

    unmount();
    expect(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "muse.navigate", deepLink: "/threads/main" },
        }),
      );
    }).not.toThrow();
  });

  it("resets missing activeThreadId only after threads finish loading and clears file query on leaving library", () => {
    window.history.replaceState({}, "", "/threads/missing");
    const onCloseAssistant = vi.fn();
    const onCloseMobileSidebar = vi.fn();

    const { result, rerender } = renderHook(
      ({ threads }: { threads: ThreadsController }) =>
        useShellNavigation({ threads, onCloseAssistant, onCloseMobileSidebar }),
      {
        initialProps: {
          threads: makeThreads({ loading: true }),
        },
      },
    );

    expect(result.current.activeThreadId).toBe("missing");

    rerender({ threads: makeThreads({ loading: false }) });
    expect(result.current.activeThreadId).toBe("main");

    act(() => {
      result.current.navigateToSystemFile("USER.md");
    });
    expect(window.location.search).toBe("?file=USER.md");

    act(() => {
      result.current.selectView("main");
    });
    expect(result.current.activeView).toBe("main");
    expect(window.location.search).toBe("");
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeSystemFileDoc(
  overrides: Partial<SystemFileContentResponse> = {},
): SystemFileContentResponse {
  return {
    name: "notes.md",
    path: "notes.md",
    kind: "file",
    content: "initial content",
    isBinary: false,
    mimeType: "text/markdown",
    size: 15,
    truncated: false,
    updatedAt: "2026-12-29T00:00:00.000Z",
    description: null,
    editable: true,
    isCore: false,
    ...overrides,
  };
}

function makeSystemFileEntry(
  overrides: Partial<SystemFileEntryDto> = {},
): SystemFileEntryDto {
  return {
    name: "notes.md",
    path: "notes.md",
    kind: "file",
    size: 15,
    updatedAt: "2026-12-29T00:00:00.000Z",
    description: null,
    editable: true,
    isCore: false,
    ...overrides,
  };
}

describe("Ticket 04 v21 system-file-helpers pure helpers", () => {
  it("re-exports extracted helpers identically from use-system-file-mutations", () => {
    expect(sortEntries).toBe(extractedSortEntries);
    expect(mapSandboxEntriesToSystemFiles).toBe(extractedMapSandboxEntries);
    expect(validateNewSystemFileName).toBe(extractedValidateNewSystemFileName);
    expect(isEditableSystemFile).toBe(extractedIsEditableSystemFile);
    expect(canDeleteSystemFileTarget).toBe(extractedCanDeleteSystemFileTarget);
  });

  it("sorts without mutating, maps sandbox entries bilingually, validates filenames, and checks edit/delete guards", () => {
    const unsorted: SystemFileEntryDto[] = [
      makeSystemFileEntry({ name: "z.md", path: "z.md" }),
      makeSystemFileEntry({ name: "dir-b", path: "dir-b", kind: "directory", editable: false, size: null }),
      makeSystemFileEntry({ name: "a.md", path: "a.md" }),
      makeSystemFileEntry({ name: "dir-a", path: "dir-a", kind: "directory", editable: false, size: null }),
    ];
    expect(sortEntries(unsorted).map((entry) => entry.name)).toEqual([
      "dir-a",
      "dir-b",
      "a.md",
      "z.md",
    ]);
    expect(unsorted.map((entry) => entry.name)).toEqual([
      "z.md",
      "dir-b",
      "a.md",
      "dir-a",
    ]);

    setCurrentLocale("en");
    expect(
      mapSandboxEntriesToSystemFiles(".", [
        { name: "reports", kind: "directory", size: 0 },
        { name: "todo.md", kind: "file", size: 22 },
      ]),
    ).toEqual([
      {
        name: "reports",
        path: "reports",
        kind: "directory",
        size: null,
        updatedAt: null,
        description: "Sandbox workspace directory",
        editable: false,
        isCore: false,
      },
      {
        name: "todo.md",
        path: "todo.md",
        kind: "file",
        size: 22,
        updatedAt: null,
        description: null,
        editable: true,
        isCore: false,
      },
    ]);

    setCurrentLocale("zh-CN");
    expect(
      mapSandboxEntriesToSystemFiles("notes", [
        { name: "sub", kind: "directory", size: 0 },
      ])[0],
    ).toMatchObject({
      path: "notes/sub",
      description: "Sandbox workspace directory",
    });
    window.localStorage.clear();

    const existing = [
      makeSystemFileEntry({ name: "notes.md", path: "notes.md" }),
      makeSystemFileEntry({ name: "sub.md", path: "dir/sub.md" }),
    ];
    expect(validateNewSystemFileName("   ", ".", existing)).toEqual({
      ok: false,
      errorKey: "File name is required",
    });
    expect(validateNewSystemFileName("a/b.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "File names cannot contain path separators",
    });
    expect(validateNewSystemFileName("a\\b.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "File names cannot contain path separators",
    });
    expect(validateNewSystemFileName("../x.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "File names cannot contain path separators",
    });
    expect(validateNewSystemFileName("SOUL.md", ".", existing)).toEqual({
      ok: false,
      errorKey: "Core System Files already exist and cannot be recreated",
    });
    expect(validateNewSystemFileName("sub.md", "dir", existing)).toEqual({
      ok: false,
      errorKey: "A file with this name already exists",
    });
    expect(validateNewSystemFileName("  fresh.md ", "dir", existing)).toEqual({
      ok: true,
      targetPath: "dir/fresh.md",
    });

    expect(isEditableSystemFile(null)).toBe(false);
    expect(isEditableSystemFile(makeSystemFileDoc({ isBinary: true }))).toBe(false);
    expect(isEditableSystemFile(makeSystemFileDoc({ editable: false }))).toBe(false);
    expect(isEditableSystemFile(makeSystemFileDoc())).toBe(true);

    expect(
      canDeleteSystemFileTarget({
        name: "SOUL.md",
        path: "SOUL.md",
        kind: "file",
        isCore: true,
      }),
    ).toBe(false);
    expect(
      canDeleteSystemFileTarget({
        name: "dir",
        path: "dir",
        kind: "directory",
        isCore: false,
      }),
    ).toBe(false);
    expect(
      canDeleteSystemFileTarget({
        name: "notes.md",
        path: "notes.md",
        kind: "file",
        isCore: false,
      }),
    ).toBe(true);
  });
});

describe("Ticket 04 v21 useSystemFileMutations concurrency and actions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setCurrentLocale("zh-CN");
    window.localStorage.clear();
  });

  it("handles applyContent, dirty tracking, save locking, stale save rejection, and revert", async () => {
    const docA = makeSystemFileDoc({ path: "a.md", name: "a.md", content: "alpha" });
    const docB = makeSystemFileDoc({ path: "b.md", name: "b.md", content: "beta" });
    const mountedRef = { current: true };
    const documentRef = { current: docA as SystemFileContentResponse | null };
    const syncDocumentState = vi.fn((content: SystemFileContentResponse) => {
      documentRef.current = content;
    });
    const clearActiveDocument = vi.fn(() => {
      documentRef.current = null;
    });
    const setDocumentState = vi.fn((content: SystemFileContentResponse | null) => {
      documentRef.current = content;
    });
    const setError = vi.fn();
    const refresh = vi.fn(async () => undefined);

    const firstPut = deferred<Response>();
    const stalePut = deferred<Response>();
    let putCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/system-files/content" && init?.method === "PUT") {
          putCalls += 1;
          return putCalls === 1 ? firstPut.promise : stalePut.promise;
        }
        return Promise.resolve(jsonResponse({ error: { message: "unexpected" } }, 404));
      }),
    );

    const { result } = renderHook(
      ({ doc }: { doc: SystemFileContentResponse | null }) =>
        useSystemFileMutations({
          documentState: doc,
          entries: [makeSystemFileEntry({ name: "a.md", path: "a.md" })],
          folderPath: ".",
          error: null,
          mountedRef,
          documentRef,
          syncDocumentState,
          clearActiveDocument,
          setDocumentState,
          setError,
          refresh,
        }),
      { initialProps: { doc: docA } },
    );

    act(() => {
      result.current.applyContent(docA);
    });
    expect(result.current.draft).toBe("alpha");
    expect(result.current.revision).toBe(1);
    expect(result.current.dirty).toBe(false);

    act(() => {
      result.current.setDraft("alpha updated");
    });
    expect(result.current.dirty).toBe(true);
    expect(setError).toHaveBeenLastCalledWith(null);

    let save1!: Promise<boolean>;
    let save2!: Promise<boolean>;
    act(() => {
      save1 = result.current.save();
      save2 = result.current.save();
    });
    expect(putCalls).toBe(1);

    let save2Result = true;
    await act(async () => {
      save2Result = await save2;
    });
    expect(save2Result).toBe(false);

    await act(async () => {
      firstPut.resolve(
        jsonResponse({ ...docA, content: "alpha updated", size: 13 }),
      );
      expect(await save1).toBe(true);
    });
    expect(result.current.dirty).toBe(false);
    expect(result.current.saving).toBe(false);
    expect(setDocumentState).toHaveBeenCalledTimes(1);

    // Revert restores draft to savedContent and increments revision
    act(() => {
      result.current.setDraft("discard me");
    });
    expect(result.current.dirty).toBe(true);
    act(() => {
      result.current.revert();
    });
    expect(result.current.draft).toBe("alpha updated");
    expect(result.current.dirty).toBe(false);
    expect(result.current.revision).toBe(2);

    // Stale save completing after switching documentRef returns false and ignores state update
    act(() => {
      result.current.setDraft("stale draft");
    });
    let staleSave!: Promise<boolean>;
    act(() => {
      staleSave = result.current.save();
    });
    expect(putCalls).toBe(2);
    documentRef.current = docB;
    await act(async () => {
      stalePut.resolve(jsonResponse({ ...docA, content: "stale draft" }));
      expect(await staleSave).toBe(false);
    });
    expect(setDocumentState).toHaveBeenCalledTimes(1);
  });

  it("validates createFile, enforces delete locks, and distinguishes active vs inactive removeEntry", async () => {
    setCurrentLocale("en");
    const docWorkspace = makeSystemFileDoc({ path: "notes.md", name: "notes.md" });
    const mountedRef = { current: true };
    const documentRef = { current: docWorkspace as SystemFileContentResponse | null };
    const syncDocumentState = vi.fn((content: SystemFileContentResponse) => {
      documentRef.current = content;
    });
    const clearActiveDocument = vi.fn(() => {
      documentRef.current = null;
    });
    const setDocumentState = vi.fn();
    const setError = vi.fn();
    const refresh = vi.fn(async () => undefined);

    const deleteDeferred = deferred<Response>();
    let putCalls = 0;
    const deleteUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/system-files/content" && init?.method === "PUT") {
          putCalls += 1;
          return Promise.resolve(
            jsonResponse(
              makeSystemFileDoc({
                name: "fresh.md",
                path: "fresh.md",
                content: "",
                size: 0,
              }),
            ),
          );
        }
        if (url.startsWith("/api/sandbox/files") && init?.method === "DELETE") {
          deleteUrls.push(url);
          if (deleteUrls.length === 1) return deleteDeferred.promise;
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "unexpected" } }, 404));
      }),
    );

    const { result, rerender } = renderHook(
      ({ doc }: { doc: SystemFileContentResponse | null }) =>
        useSystemFileMutations({
          documentState: doc,
          entries: [makeSystemFileEntry({ name: "notes.md", path: "notes.md" })],
          folderPath: ".",
          error: null,
          mountedRef,
          documentRef,
          syncDocumentState,
          clearActiveDocument,
          setDocumentState,
          setError,
          refresh,
        }),
      { initialProps: { doc: makeSystemFileDoc({ name: "SOUL.md", path: "SOUL.md", isCore: true }) } },
    );

    // Core file cannot be removed
    await act(async () => {
      expect(await result.current.remove()).toBe(false);
    });
    expect(deleteUrls).toHaveLength(0);

    // Invalid filename rejected without network call
    await act(async () => {
      expect(await result.current.createFile("SOUL.md")).toBe(false);
    });
    expect(putCalls).toBe(0);
    expect(setError).toHaveBeenCalledWith(
      "Core System Files already exist and cannot be recreated",
    );

    // Valid createFile sends PUT, syncs document, and refreshes
    await act(async () => {
      expect(await result.current.createFile("fresh.md")).toBe(true);
    });
    expect(putCalls).toBe(1);
    expect(syncDocumentState).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    // Guarded removeEntry skips core files and directories
    await act(async () => {
      expect(
        await result.current.removeEntry({
          name: "SOUL.md",
          path: "SOUL.md",
          kind: "file",
          isCore: true,
        }),
      ).toBe(false);
      expect(
        await result.current.removeEntry({
          name: "reports",
          path: "reports",
          kind: "directory",
          isCore: false,
        }),
      ).toBe(false);
    });
    expect(deleteUrls).toHaveLength(0);

    // Switch to workspace doc and verify mutatingRef locks concurrent remove() calls
    documentRef.current = docWorkspace;
    rerender({ doc: docWorkspace });
    let rem1!: Promise<boolean>;
    let rem2!: Promise<boolean>;
    act(() => {
      rem1 = result.current.remove();
      rem2 = result.current.remove();
    });
    expect(deleteUrls).toHaveLength(1);
    await act(async () => {
      expect(await rem2).toBe(false);
      deleteDeferred.resolve(new Response(null, { status: 204 }));
      expect(await rem1).toBe(true);
    });
    expect(clearActiveDocument).toHaveBeenCalledTimes(1);

    // removeEntry for non-active file does NOT clear open document
    documentRef.current = docWorkspace;
    await act(async () => {
      expect(
        await result.current.removeEntry({
          name: "other.md",
          path: "other.md",
          kind: "file",
          isCore: false,
        }),
      ).toBe(true);
    });
    expect(clearActiveDocument).toHaveBeenCalledTimes(1);

    // removeEntry for active file DOES clear open document
    await act(async () => {
      expect(
        await result.current.removeEntry({
          name: "notes.md",
          path: "notes.md",
          kind: "file",
          isCore: false,
        }),
      ).toBe(true);
    });
    expect(clearActiveDocument).toHaveBeenCalledTimes(2);

    // remove() must NOT clear active document if Owner switched to another file while DELETE was in flight
    const docOther = makeSystemFileDoc({ name: "other.md", path: "other.md", content: "keep me" });
    const switchDeleteDeferred = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/sandbox/files?") && init?.method === "DELETE") {
          return switchDeleteDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    documentRef.current = docWorkspace;
    rerender({ doc: docWorkspace });
    let removeWhileSwitching!: Promise<boolean>;
    act(() => {
      removeWhileSwitching = result.current.remove();
    });
    documentRef.current = docOther;
    rerender({ doc: docOther });
    await act(async () => {
      switchDeleteDeferred.resolve(new Response(null, { status: 204 }));
      expect(await removeWhileSwitching).toBe(true);
    });
    expect(clearActiveDocument).toHaveBeenCalledTimes(2);

    // createFile() enforces mutatingRef mutual exclusion and avoids clobbering switched doc
    const createDeferred = deferred<Response>();
    let concurrentCreatePuts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/system-files/content" && init?.method === "PUT") {
          concurrentCreatePuts += 1;
          return createDeferred.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );
    let c1!: Promise<boolean>;
    let c2!: Promise<boolean>;
    act(() => {
      c1 = result.current.createFile("concurrent-a.md");
      c2 = result.current.createFile("concurrent-b.md");
    });
    expect(concurrentCreatePuts).toBe(1);
    documentRef.current = docWorkspace;
    rerender({ doc: docWorkspace });
    await act(async () => {
      expect(await c2).toBe(false);
      createDeferred.resolve(
        jsonResponse(makeSystemFileDoc({ name: "concurrent-a.md", path: "concurrent-a.md", content: "" })),
      );
      expect(await c1).toBe(true);
    });
    expect(syncDocumentState).toHaveBeenCalledTimes(1);
  });
});
