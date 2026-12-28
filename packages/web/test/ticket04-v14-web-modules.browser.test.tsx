import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServerDto } from "@muse/shared";
import { SystemFileBinaryPreview } from "../src/components/system-files/system-file-binary-preview";
import {
  SystemFileCreateDialog,
  SystemFileDeleteDialog,
} from "../src/components/system-files/system-file-dialogs";
import { useMcpConnectors } from "../src/hooks/use-mcp-connectors";
import { useSentinel } from "../src/hooks/use-sentinel";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const wrapper = ({ children }: { children: ReactNode }) => (
  <LocaleProvider>{children}</LocaleProvider>
);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeServer(overrides: Partial<McpServerDto> = {}): McpServerDto {
  return {
    id: "mcp-1",
    name: "Docs",
    transport: "http",
    url: "https://mcp.example.com",
    command: null,
    args: [],
    headerNames: ["Authorization"],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    lastCheckedAt: "2026-12-20T00:00:00.000Z",
    tools: [
      {
        name: "search",
        toolRef: "mcp:mcp-1:search",
        description: "Search docs",
        effect: "ask",
        inputSchema: { type: "object" },
      },
    ],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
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

class FakeWebSocket {
  url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  close() {
    this.readyState = 3;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setCurrentLocale("en");
});

describe("Ticket 04 v14 useMcpConnectors lifecycle hygiene", () => {
  it("ignores stale load() responses when a newer request resolves first", async () => {
    const initial = makeServer({ id: "mcp-0", name: "Initial" });
    const stale = deferred<Response>();
    const fresh = deferred<Response>();
    let callCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/connectors/mcp") {
          callCount += 1;
          if (callCount === 1) return Promise.resolve(jsonResponse({ servers: [initial] }));
          if (callCount === 2) return stale.promise;
          return fresh.promise;
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const { result } = renderHook(() => useMcpConnectors(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let pStale!: Promise<void>;
    let pFresh!: Promise<void>;
    act(() => {
      pStale = result.current.load();
      pFresh = result.current.load();
    });

    await act(async () => {
      fresh.resolve(jsonResponse({ servers: [makeServer({ id: "mcp-fresh", name: "Fresh" })] }));
      await pFresh;
    });
    expect(result.current.servers.map((s) => s.id)).toEqual(["mcp-fresh"]);

    await act(async () => {
      stale.resolve(jsonResponse({ servers: [makeServer({ id: "mcp-stale", name: "Stale" })] }));
      await pStale;
    });
    expect(result.current.servers.map((s) => s.id)).toEqual(["mcp-fresh"]);
  });

  it("skips state updates without console errors when unmounted during in-flight load and mutations", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pendingLoad = deferred<Response>();
    const pendingCreate = deferred<Response>();
    const pendingUpdate = deferred<Response>();
    const pendingTest = deferred<Response>();
    const pendingToggle = deferred<Response>();
    const pendingRefresh = deferred<Response>();
    const pendingDelete = deferred<Response>();
    const pendingPolicy = deferred<Response>();
    const server = makeServer();

    const mountCase = async (
      action: (hook: ReturnType<typeof useMcpConnectors>) => Promise<void>,
      settle: () => void,
    ) => {
      const { result, unmount } = renderHook(() => useMcpConnectors(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      let task!: Promise<void>;
      act(() => {
        task = action(result.current);
      });
      unmount();
      await act(async () => {
        settle();
        await task;
      });
    };

    let holdNextLoad = false;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/connectors/mcp" && method === "GET") {
          if (holdNextLoad) {
            holdNextLoad = false;
            return pendingLoad.promise;
          }
          return Promise.resolve(jsonResponse({ servers: [server] }));
        }
        if (url === "/api/connectors/mcp" && method === "POST") return pendingCreate.promise;
        if (url === `/api/connectors/mcp/${server.id}` && method === "PUT") return pendingUpdate.promise;
        if (url === `/api/connectors/mcp/${server.id}/test`) return pendingTest.promise;
        if (url === `/api/connectors/mcp/${server.id}/disable`) return pendingToggle.promise;
        if (url === `/api/connectors/mcp/${server.id}/refresh`) return pendingRefresh.promise;
        if (url === `/api/connectors/mcp/${server.id}` && method === "DELETE") return pendingDelete.promise;
        if (url.includes("/policy")) return pendingPolicy.promise;
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    await mountCase(
      (h) => {
        holdNextLoad = true;
        return h.load();
      },
      () => pendingLoad.resolve(jsonResponse({ servers: [server] })),
    );
    {
      const { result, unmount } = renderHook(() => useMcpConnectors(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => {
        result.current.setName("New");
        result.current.setUrl("https://new.example.com");
      });
      let task!: Promise<void>;
      act(() => {
        task = result.current.handleCreate({
          preventDefault() {},
        } as unknown as React.FormEvent<HTMLFormElement>);
      });
      unmount();
      await act(async () => {
        pendingCreate.resolve(jsonResponse({ server }));
        await task;
      });
    }
    {
      const { result, unmount } = renderHook(() => useMcpConnectors(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => {
        result.current.beginEdit(server);
      });
      let task!: Promise<void>;
      act(() => {
        task = result.current.handleUpdate({
          preventDefault() {},
        } as unknown as React.FormEvent<HTMLFormElement>);
      });
      expect(result.current.busy).toBe("update");
      unmount();
      await act(async () => {
        pendingUpdate.resolve(jsonResponse({ server }));
        await task;
      });
    }
    await mountCase(
      (h) => h.handleTest(server),
      () => pendingTest.resolve(jsonResponse({ ok: true, server, tools: server.tools, error: null })),
    );
    await mountCase(
      (h) => h.handleToggle(server),
      () => pendingToggle.reject(new Error("boom")),
    );
    await mountCase(
      (h) => h.handleRefresh(server),
      () => pendingRefresh.resolve(jsonResponse({ server })),
    );
    await mountCase(
      (h) => h.handleDelete(server),
      () => pendingDelete.resolve(new Response(null, { status: 204 })),
    );
    await mountCase(
      (h) => h.handlePolicyChange(server, "mcp:mcp-1:search", "deny"),
      () => pendingPolicy.resolve(jsonResponse({ server, tool: { name: "search", effect: "deny" } })),
    );

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("resets edit form when deleting the active server and discards stale in-flight loads", async () => {
    const server = makeServer({
      id: "mcp-edit",
      name: "Editing Server",
      headerNames: ["X-Secret"],
    });
    const slowLoad = deferred<Response>();
    let loadCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/connectors/mcp" && method === "GET") {
          loadCount += 1;
          if (loadCount === 1) return Promise.resolve(jsonResponse({ servers: [server] }));
          return slowLoad.promise;
        }
        if (url === `/api/connectors/mcp/${server.id}` && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const { result } = renderHook(() => useMcpConnectors(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.beginEdit(server);
      result.current.setClearHeaders(true);
    });
    expect(result.current.editingId).toBe(server.id);
    expect(result.current.editingHeaderNames).toEqual(["X-Secret"]);

    let staleLoad!: Promise<void>;
    act(() => {
      staleLoad = result.current.load();
    });
    await act(async () => {
      await result.current.handleDelete(server);
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.name).toBe("");
    expect(result.current.editingHeaderNames).toEqual([]);
    expect(result.current.clearHeaders).toBe(false);
    expect(result.current.servers).toEqual([]);

    await act(async () => {
      slowLoad.resolve(jsonResponse({ servers: [server] }));
      await staleLoad;
    });
    expect(result.current.servers).toEqual([]);
  });
});

describe("Ticket 04 v14 useSentinel lifecycle and audit hygiene", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  });

  const emptyAuditPage = (ids: string[] = []) => ({
    entries: ids.map((id) => ({
      id,
      ts: "2026-12-20T00:00:00.000Z",
      source: "mcp" as const,
      decision: "allow" as const,
      reasonCode: "POLICY_MATCH",
      target: "https://example.com",
      runId: "run-99",
      threadId: null,
      policyId: null,
      method: "GET",
      statusCode: 200,
      tainted: false,
      detail: null,
    })),
    total: ids.length,
    limit: 50,
    offset: 0,
  });

  it("ignores stale loadAudit responses and preserves appliedFilters when loadAudit fails", async () => {
    const stale = deferred<Response>();
    const fresh = deferred<Response>();
    const failing = deferred<Response>();
    let auditCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/sentinel/policies") {
          return Promise.resolve(jsonResponse({ policies: [] }));
        }
        if (url.startsWith("/api/approvals")) {
          return Promise.resolve(jsonResponse({ approvals: [] }));
        }
        if (url.startsWith("/api/sentinel/audit")) {
          auditCall += 1;
          if (auditCall === 1) return Promise.resolve(jsonResponse(emptyAuditPage(["init"])));
          if (auditCall === 2) return stale.promise;
          if (auditCall === 3) return fresh.promise;
          if (auditCall === 4) return failing.promise;
          return Promise.resolve(jsonResponse(emptyAuditPage(["run"])));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const { result } = renderHook(() => useSentinel(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let pStale!: Promise<void>;
    let pFresh!: Promise<void>;
    act(() => {
      pStale = result.current.loadAudit({
        decision: "deny",
        source: "",
        reasonCode: "",
        target: "",
        runId: "",
        from: "",
        to: "",
      });
      pFresh = result.current.loadAudit({
        decision: "allow",
        source: "mcp",
        reasonCode: "",
        target: "",
        runId: "",
        from: "",
        to: "",
      });
    });

    await act(async () => {
      fresh.resolve(jsonResponse(emptyAuditPage(["fresh"])));
      await pFresh;
    });
    expect(result.current.audit?.entries.map((e) => e.id)).toEqual(["fresh"]);
    expect(result.current.appliedFilters.decision).toBe("allow");

    await act(async () => {
      stale.resolve(jsonResponse(emptyAuditPage(["stale"])));
      await pStale;
    });
    expect(result.current.audit?.entries.map((e) => e.id)).toEqual(["fresh"]);
    expect(result.current.appliedFilters.decision).toBe("allow");

    let pFail!: Promise<void>;
    act(() => {
      pFail = result.current.loadAudit({
        decision: "ask",
        source: "egress",
        reasonCode: "",
        target: "",
        runId: "",
        from: "",
        to: "",
      });
    });
    await act(async () => {
      failing.resolve(jsonResponse({ error: { message: "Audit offline" } }, 500));
      await pFail;
    });
    expect(result.current.appliedFilters.decision).toBe("allow");
    expect(result.current.appliedFilters.source).toBe("mcp");
    expect(result.current.notice?.kind).toBe("error");
  });

  it("handles run-audit jump and quick source filtering against appliedFilters", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/sentinel/policies") {
          return Promise.resolve(jsonResponse({ policies: [] }));
        }
        if (url.startsWith("/api/approvals")) {
          return Promise.resolve(jsonResponse({ approvals: [] }));
        }
        if (url.startsWith("/api/sentinel/audit")) {
          requestedUrls.push(url);
          return Promise.resolve(jsonResponse(emptyAuditPage(["ok"])));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const { result } = renderHook(() => useSentinel(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.handleFilterAuditByRun("run-99");
    });
    await waitFor(() => expect(result.current.appliedFilters.runId).toBe("run-99"));
    expect(result.current.filters.runId).toBe("run-99");
    expect(requestedUrls.some((u) => u.includes("runId=run-99"))).toBe(true);

    act(() => {
      result.current.handleQuickFilterSource("mcp");
    });
    await waitFor(() => expect(result.current.appliedFilters.source).toBe("mcp"));
    expect(result.current.appliedFilters.runId).toBe("run-99");
    expect(requestedUrls.some((u) => u.includes("runId=run-99") && u.includes("source=mcp"))).toBe(true);
  });

  it("suppresses download side effects and state errors when unmounted during pending export or policy calls", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL");
    const pendingExport = deferred<Response>();
    const pendingPolicy = deferred<Response>();
    const pendingSubmit = deferred<Response>();
    let policyCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/sentinel/policies" && method === "GET") {
          policyCall += 1;
          return policyCall === 1
            ? Promise.resolve(jsonResponse({ policies: [] }))
            : pendingPolicy.promise;
        }
        if (url === "/api/sentinel/policies" && method === "POST") {
          return pendingSubmit.promise;
        }
        if (url.startsWith("/api/approvals")) {
          return Promise.resolve(jsonResponse({ approvals: [] }));
        }
        if (url.startsWith("/api/sentinel/audit/export")) {
          return pendingExport.promise;
        }
        if (url.startsWith("/api/sentinel/audit")) {
          return Promise.resolve(jsonResponse(emptyAuditPage([])));
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const { result, unmount } = renderHook(() => useSentinel(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    let exportTask!: Promise<void>;
    let policyTask!: Promise<void>;
    let submitTask!: Promise<void>;
    act(() => {
      exportTask = result.current.handleExportAudit("json");
      policyTask = result.current.loadPolicies();
      submitTask = result.current.handleSubmit({
        preventDefault() {},
      } as unknown as React.FormEvent<HTMLFormElement>);
    });
    unmount();

    await act(async () => {
      pendingExport.resolve(new Response('{"entries":[]}', { status: 200 }));
      pendingPolicy.reject(new Error("unmounted policy error"));
      pendingSubmit.resolve(jsonResponse({ error: { message: "nope" } }, 500));
      await Promise.all([exportTask, policyTask, submitTask]);
    });

    expect(createObjectUrlSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Ticket 04 v14 System Files presentational components", () => {
  it("renders SystemFileBinaryPreview for images and non-image binaries", () => {
    const onBack = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SystemFileBinaryPreview
          document={{
            name: "photo.png",
            path: "photo.png",
            mimeType: "image/png",
            size: 2048,
          }}
          onBack={onBack}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("system-file-binary")).toBeTruthy();
    expect(screen.getByTestId("system-file-image")).toBeTruthy();
    const download = screen.getByTestId("system-file-binary-download");
    expect(download.getAttribute("href")).toBe(
      "/api/sandbox/files/raw?path=photo.png&download=1",
    );
    expect(download.getAttribute("download")).toBe("photo.png");
    expect(download.querySelector('svg[data-icon="inline-start"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId("system-file-binary-back"));
    expect(onBack).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <SystemFileBinaryPreview
          document={{
            name: "report.pdf",
            path: "docs/report.pdf",
            mimeType: "application/pdf",
            size: 4096,
          }}
          onBack={onBack}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("system-file-image")).toBeNull();
    expect(screen.getByText(/application\/pdf · 4(\.0)? KB/)).toBeTruthy();
    expect(
      screen.getByText(/This binary file cannot be edited inline|二进制文件/),
    ).toBeTruthy();
  });

  it("handles SystemFileCreateDialog validation, error display, and busy close guard", () => {
    const onFileNameChange = vi.fn();
    const onClose = vi.fn();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <SystemFileCreateDialog
          open={false}
          fileName=""
          busy={false}
          error={null}
          onFileNameChange={onFileNameChange}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("system-file-create-dialog")).toBeNull();

    rerender(
      <LocaleProvider>
        <SystemFileCreateDialog
          open
          fileName="   "
          busy={false}
          error="Bad file name"
          onFileNameChange={onFileNameChange}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );
    const submitBlank = screen.getByTestId("system-file-create-submit");
    expect(submitBlank.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Bad file name")).toBeTruthy();
    fireEvent.change(screen.getByTestId("system-file-create-name"), {
      target: { value: "notes.md" },
    });
    expect(onFileNameChange).toHaveBeenCalledWith("notes.md");

    rerender(
      <LocaleProvider>
        <SystemFileCreateDialog
          open
          fileName="notes.md"
          busy={false}
          error={null}
          onFileNameChange={onFileNameChange}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("system-file-create-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <SystemFileCreateDialog
          open
          fileName="notes.md"
          busy
          error={null}
          onFileNameChange={onFileNameChange}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );
    const busySubmit = screen.getByTestId("system-file-create-submit");
    expect(busySubmit.getAttribute("aria-busy")).toBe("true");
    expect(busySubmit.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByTestId("system-file-create-cancel").hasAttribute("disabled"),
    ).toBe(true);
    expect(
      busySubmit
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("handles SystemFileDeleteDialog core guard, confirmation, and busy spinner", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={null}
          busy={false}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("system-file-delete-dialog")).toBeNull();

    rerender(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "draft.md", path: "draft.md", kind: "file", isCore: false }}
          busy={false}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText(/draft\.md/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("system-file-delete-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "SOUL.md", path: "SOUL.md", kind: "file", isCore: true }}
          busy={false}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("system-file-delete-confirm").hasAttribute("disabled"),
    ).toBe(true);

    rerender(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "draft.md", path: "draft.md", kind: "file", isCore: false }}
          busy
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    const busyConfirm = screen.getByTestId("system-file-delete-confirm");
    expect(busyConfirm.getAttribute("aria-busy")).toBe("true");
    expect(busyConfirm.hasAttribute("disabled")).toBe(true);
    expect(
      busyConfirm
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("useSentinel.loadAudit() refreshes using appliedFilters rather than unsubmitted draft filters", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/sentinel/policies")) {
          return Promise.resolve(jsonResponse({ policies: [] }));
        }
        if (url.startsWith("/api/approvals")) {
          return Promise.resolve(jsonResponse({ approvals: [] }));
        }
        if (url.startsWith("/api/sentinel/audit")) {
          requestedUrls.push(url);
          return Promise.resolve(jsonResponse(makeAuditResponse(1)));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useSentinel(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.setFilters((current) => ({
        ...current,
        target: "unsubmitted-draft.example",
      }));
    });

    await act(async () => {
      await result.current.loadAudit();
    });

    const lastAuditUrl = requestedUrls[requestedUrls.length - 1] ?? "";
    expect(lastAuditUrl).not.toContain("unsubmitted-draft.example");
    expect(result.current.appliedFilters.target).toBe("");
    expect(result.current.filters.target).toBe("unsubmitted-draft.example");
  });
});
