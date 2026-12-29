import { act, renderHook } from "@testing-library/react";
import { createElement, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataExportResponse, DataResetResponse, SandboxResetResponse } from "@muse/shared";
import { useDataControls } from "../src/hooks/use-data-controls";
import { useSandboxReset } from "../src/hooks/use-sandbox-reset";
import { LocaleProvider } from "../src/lib/i18n";

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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

function makeExportBundle(): DataExportResponse {
  return {
    schemaVersion: 1,
    exportedAt: "2026-12-29T00:00:00.000Z",
    service: "muse-control-plane",
    version: "1.0.0",
    owner: { id: "owner", createdAt: "2026-12-29T00:00:00.000Z" } as DataExportResponse["owner"],
    threads: [],
    messages: [],
    memories: [],
    goals: [],
    ideas: [],
    feed: [],
    routines: [],
    artifacts: [],
    systemFiles: [],
    settings: {} as DataExportResponse["settings"],
  };
}

function makeResetResponse(): DataResetResponse {
  return {
    reset: true,
    resetAt: "2026-12-29T00:00:00.000Z",
    sandboxReset: true,
    preserved: { owner: true, masterKey: true },
  };
}

function makeSandboxResetResponse(): SandboxResetResponse {
  return {
    cleared: true,
    browserProfileCleared: false,
    artifactsPreserved: true,
  };
}

const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
const originalAnchorClick = Object.getOwnPropertyDescriptor(
  HTMLAnchorElement.prototype,
  "click",
);

let createObjectUrlSpy: ReturnType<typeof vi.fn>;
let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;
let anchorClickSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  createObjectUrlSpy = vi.fn(() => "blob:v17-test");
  revokeObjectUrlSpy = vi.fn();
  anchorClickSpy = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    value: createObjectUrlSpy,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    value: revokeObjectUrlSpy,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(HTMLAnchorElement.prototype, "click", {
    value: anchorClickSpy,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  if (originalCreateObjectUrl) {
    Object.defineProperty(URL, "createObjectURL", originalCreateObjectUrl);
  } else {
    Reflect.deleteProperty(URL, "createObjectURL");
  }
  if (originalRevokeObjectUrl) {
    Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectUrl);
  } else {
    Reflect.deleteProperty(URL, "revokeObjectURL");
  }
  if (originalAnchorClick) {
    Object.defineProperty(HTMLAnchorElement.prototype, "click", originalAnchorClick);
  } else {
    Reflect.deleteProperty(HTMLAnchorElement.prototype, "click");
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 v17 useDataControls synchronous busyRef & mountedRef hardening", () => {
  it("blocks same-tick duplicate exportAll + concurrent exportMemory and unlocks after resolve/error", async () => {
    const exportGate = deferred<Response>();
    let exportCalls = 0;
    let memoryExportCalls = 0;
    let failNext = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/data/export") {
          exportCalls += 1;
          if (failNext) {
            failNext = false;
            return jsonResponse({ error: { message: "export failed" } }, 500);
          }
          return exportGate.promise;
        }
        if (url === "/api/memories/export") {
          memoryExportCalls += 1;
          return new Response("# Memory\n", {
            status: 200,
            headers: { "content-type": "text/markdown" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useDataControls(), { wrapper });

    let first!: Promise<void>;
    let dup!: Promise<void>;
    let cross!: Promise<void>;
    act(() => {
      first = result.current.exportAll();
      dup = result.current.exportAll();
      cross = result.current.exportMemory();
    });
    expect(exportCalls).toBe(1);
    expect(memoryExportCalls).toBe(0);
    expect(result.current.busy).toBe("export-all");

    await act(async () => {
      exportGate.resolve(jsonResponse(makeExportBundle()));
      await Promise.all([first, dup, cross]);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("ok");
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    failNext = true;
    await act(async () => {
      await result.current.exportAll();
    });
    expect(exportCalls).toBe(2);
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("export failed");

    await act(async () => {
      await result.current.exportMemory();
    });
    expect(memoryExportCalls).toBe(1);
    expect(result.current.busy).toBeNull();
  });

  it("blocks same-tick duplicate exportMemory, submitImport, and resetMuse calls", async () => {
    const memoryExportGate = deferred<Response>();
    const memoryImportGate = deferred<Response>();
    const resetGate = deferred<Response>();
    let memoryExportCalls = 0;
    let memoryImportCalls = 0;
    let resetCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories/export" && method === "GET") {
          memoryExportCalls += 1;
          return memoryExportGate.promise;
        }
        if (url === "/api/memories/import" && method === "POST") {
          memoryImportCalls += 1;
          return memoryImportGate.promise;
        }
        if (url === "/api/data/reset" && method === "POST") {
          resetCalls += 1;
          return resetGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useDataControls(), { wrapper });

    let e1!: Promise<void>;
    let e2!: Promise<void>;
    act(() => {
      e1 = result.current.exportMemory();
      e2 = result.current.exportMemory();
    });
    expect(memoryExportCalls).toBe(1);
    expect(result.current.busy).toBe("memory-export");
    await act(async () => {
      memoryExportGate.resolve(
        new Response("# Memory\n", {
          status: 200,
          headers: { "content-type": "text/markdown" },
        }),
      );
      await Promise.all([e1, e2]);
    });
    expect(result.current.busy).toBeNull();

    act(() => {
      result.current.setImportOpen(true);
      result.current.setImportText("# Fact\n- Owner likes TDD.");
    });
    const fakeEvent = { preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>;
    let i1!: Promise<void>;
    let i2!: Promise<void>;
    act(() => {
      i1 = result.current.submitImport(fakeEvent);
      i2 = result.current.submitImport(fakeEvent);
    });
    expect(memoryImportCalls).toBe(1);
    expect(result.current.busy).toBe("memory-import");
    await act(async () => {
      memoryImportGate.resolve(jsonResponse({ imported: 1, skipped: 0, total: 1 }));
      await Promise.all([i1, i2]);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.importOpen).toBe(false);
    expect(result.current.importText).toBe("");

    act(() => {
      result.current.setResetConfirmation("RESET");
    });
    let r1!: Promise<void>;
    let r2!: Promise<void>;
    act(() => {
      r1 = result.current.resetMuse();
      r2 = result.current.resetMuse();
    });
    expect(resetCalls).toBe(1);
    expect(result.current.busy).toBe("reset");
    await act(async () => {
      resetGate.resolve(jsonResponse(makeResetResponse()));
      await Promise.all([r1, r2]);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.resetConfirmation).toBe("");
  });

  it("suppresses downloads, reset events, imports, and state updates after unmount", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const resetEventSpy = vi.fn();
    window.addEventListener("muse-data-reset", resetEventSpy);

    const exportGate = deferred<Response>();
    const memoryExportGate = deferred<Response>();
    const resetGate = deferred<Response>();
    const importGate = deferred<Response>();
    let importCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/data/export") return exportGate.promise;
        if (url === "/api/memories/export") return memoryExportGate.promise;
        if (url === "/api/data/reset" && method === "POST") return resetGate.promise;
        if (url === "/api/memories/import" && method === "POST") {
          importCalls += 1;
          return importGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    try {
      const hExport = renderHook(() => useDataControls(), { wrapper });
      let pendingExport!: Promise<void>;
      act(() => {
        pendingExport = hExport.result.current.exportAll();
      });
      hExport.unmount();
      await act(async () => {
        exportGate.resolve(jsonResponse(makeExportBundle()));
        await pendingExport;
      });
      expect(createObjectUrlSpy).not.toHaveBeenCalled();
      expect(anchorClickSpy).not.toHaveBeenCalled();

      const hMemExport = renderHook(() => useDataControls(), { wrapper });
      let pendingMemExport!: Promise<void>;
      act(() => {
        pendingMemExport = hMemExport.result.current.exportMemory();
      });
      hMemExport.unmount();
      await act(async () => {
        memoryExportGate.resolve(
          new Response("# Memory\n", {
            status: 200,
            headers: { "content-type": "text/markdown" },
          }),
        );
        await pendingMemExport;
      });
      expect(createObjectUrlSpy).not.toHaveBeenCalled();
      expect(anchorClickSpy).not.toHaveBeenCalled();

      const hReset = renderHook(() => useDataControls(), { wrapper });
      act(() => {
        hReset.result.current.setResetConfirmation("RESET");
      });
      let pendingReset!: Promise<void>;
      act(() => {
        pendingReset = hReset.result.current.resetMuse();
      });
      hReset.unmount();
      await act(async () => {
        resetGate.resolve(jsonResponse(makeResetResponse()));
        await pendingReset;
      });
      expect(resetEventSpy).not.toHaveBeenCalled();

      const hImport = renderHook(() => useDataControls(), { wrapper });
      act(() => {
        hImport.result.current.setImportText("# Note\n- A");
      });
      let pendingImport!: Promise<void>;
      act(() => {
        pendingImport = hImport.result.current.submitImport({
          preventDefault: vi.fn(),
        } as unknown as FormEvent<HTMLFormElement>);
      });
      hImport.unmount();
      await act(async () => {
        importGate.resolve(jsonResponse({ imported: 1, skipped: 0, total: 1 }));
        await pendingImport;
      });
      expect(importCalls).toBe(1);

      const hFile = renderHook(() => useDataControls(), { wrapper });
      const fileTextGate = deferred<string>();
      const fakeInput = {
        files: [{ text: () => fileTextGate.promise }],
        value: "memory.md",
      };
      let pendingFile!: Promise<void>;
      act(() => {
        pendingFile = hFile.result.current.importFile({
          target: fakeInput,
        } as unknown as ChangeEvent<HTMLInputElement>);
      });
      hFile.unmount();
      await act(async () => {
        fileTextGate.resolve("# Late\n- Ignored");
        await pendingFile;
      });
      expect(importCalls).toBe(1);
      expect(fakeInput.value).toBe("");
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("muse-data-reset", resetEventSpy);
    }
  });

  it("acquires busyRef synchronously before file.text() resolves so overlapping importFile and exportAll cannot race", async () => {
    const fileTextGate1 = deferred<string>();
    const fileTextGate2 = deferred<string>();
    let importCalls = 0;
    let exportCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories/import" && method === "POST") {
          importCalls += 1;
          return jsonResponse({ imported: 1, skipped: 0, total: 1 });
        }
        if (url === "/api/data/export" && method === "GET") {
          exportCalls += 1;
          return jsonResponse(makeExportBundle());
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useDataControls(), { wrapper });
    const input1 = {
      files: [{ text: () => fileTextGate1.promise }],
      value: "first.md",
    };
    const input2 = {
      files: [{ text: () => fileTextGate2.promise }],
      value: "second.md",
    };

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    let pExport!: Promise<void>;
    act(() => {
      p1 = result.current.importFile({
        target: input1,
      } as unknown as ChangeEvent<HTMLInputElement>);
      p2 = result.current.importFile({
        target: input2,
      } as unknown as ChangeEvent<HTMLInputElement>);
      pExport = result.current.exportAll();
    });

    // busyRef and UI busy must be acquired synchronously before file.text() resolves
    expect(result.current.busy).toBe("memory-import");
    expect(input1.value).toBe("");
    expect(input2.value).toBe("");
    expect(exportCalls).toBe(0);

    await act(async () => {
      fileTextGate2.resolve("# Second\n- Should never import");
      fileTextGate1.resolve("# First\n- Imported once");
      await Promise.all([p1, p2, pExport]);
    });

    expect(importCalls).toBe(1);
    expect(exportCalls).toBe(0);
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("ok");

    // Failing file.text() unlocks busyRef cleanly for subsequent actions
    const failingInput = {
      files: [{ text: () => Promise.reject(new Error("read error")) }],
      value: "bad.md",
    };
    await act(async () => {
      await result.current.importFile({
        target: failingInput,
      } as unknown as ChangeEvent<HTMLInputElement>);
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("read error");

    await act(async () => {
      await result.current.exportAll();
    });
    expect(exportCalls).toBe(1);
  });
});

describe("Ticket 01 v17 useSandboxReset synchronous busyRef & mountedRef hardening", () => {
  it("blocks same-tick duplicate handleReset calls and unlocks after resolve/error", async () => {
    const resetGate = deferred<Response>();
    let resetCalls = 0;
    let failNext = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/sandbox/reset" && init?.method === "POST") {
          resetCalls += 1;
          if (failNext) {
            failNext = false;
            return jsonResponse({ error: { message: "sandbox busy" } }, 500);
          }
          return resetGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { result } = renderHook(() => useSandboxReset(), { wrapper });

    let r1!: Promise<void>;
    let r2!: Promise<void>;
    act(() => {
      r1 = result.current.handleReset();
      r2 = result.current.handleReset();
    });
    expect(resetCalls).toBe(1);
    expect(result.current.busy).toBe(true);

    await act(async () => {
      resetGate.resolve(jsonResponse(makeSandboxResetResponse()));
      await Promise.all([r1, r2]);
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.notice?.kind).toBe("ok");

    failNext = true;
    await act(async () => {
      await result.current.handleReset();
    });
    expect(resetCalls).toBe(2);
    expect(result.current.busy).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("sandbox busy");
  });

  it("ignores late handleReset resolve and reject after unmount", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const resolveGate = deferred<Response>();
    const rejectGate = deferred<Response>();
    let attempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        attempt += 1;
        return attempt === 1 ? resolveGate.promise : rejectGate.promise;
      }),
    );

    const first = renderHook(() => useSandboxReset(), { wrapper });
    let pendingFirst!: Promise<void>;
    act(() => {
      pendingFirst = first.result.current.handleReset();
    });
    first.unmount();
    await act(async () => {
      resolveGate.resolve(jsonResponse(makeSandboxResetResponse()));
      await pendingFirst;
    });

    const second = renderHook(() => useSandboxReset(), { wrapper });
    let pendingSecond!: Promise<void>;
    act(() => {
      pendingSecond = second.result.current.handleReset();
    });
    second.unmount();
    await act(async () => {
      rejectGate.reject(new Error("aborted after unmount"));
      await pendingSecond;
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
