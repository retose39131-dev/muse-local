import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  DataExportResponse,
  DataResetResponse,
  SandboxResetResponse,
} from "@muse/shared";
import { DataControlsPanel } from "../src/components/settings/data-controls-panel";
import { LocaleProvider } from "../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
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
    threads: [{ id: "main" } as DataExportResponse["threads"][number]],
    messages: [],
    memories: [{ id: 1 } as DataExportResponse["memories"][number]],
    goals: [],
    ideas: [],
    feed: [],
    routines: [],
    artifacts: [{ id: "a1" } as DataExportResponse["artifacts"][number]],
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

function assertCleanButtonIcon(button: HTMLElement, { spinning }: { spinning: boolean }) {
  const icon = button.querySelector("svg[data-icon='inline-start']");
  expect(icon, `${button.getAttribute("data-testid")} should render inline-start svg`).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).not.toContain("size-3.5");
  expect(className).not.toContain("size-4");
  if (spinning) {
    expect(className).toContain("animate-spin");
  } else {
    expect(className).not.toContain("animate-spin");
  }
}

const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
const originalAnchorClick = Object.getOwnPropertyDescriptor(
  HTMLAnchorElement.prototype,
  "click",
);

describe("Ticket 01 v17 DataControlsPanel & SandboxResetPanel shadcn busy hygiene", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn(() => "blob:v17-browser-test"),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(HTMLAnchorElement.prototype, "click", {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    cleanup();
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

  it("renders calm root and idle aria-busy='false', clean inline-start icons, and FieldGroup/Field subview layouts", () => {
    render(
      <LocaleProvider>
        <DataControlsPanel />
      </LocaleProvider>,
    );

    const exportAllBtn = screen.getByTestId("data-export-all");
    expect(exportAllBtn.getAttribute("aria-busy")).toBe("false");
    expect(screen.queryByTestId("data-reset-confirmation")).toBeNull();

    // Memory & Import subview
    fireEvent.click(screen.getByTestId("data-memory-open"));
    const memExportBtn = screen.getByTestId("data-memory-export");
    expect(memExportBtn.getAttribute("aria-busy")).toBe("false");
    assertCleanButtonIcon(memExportBtn, { spinning: false });

    fireEvent.click(screen.getByTestId("data-memory-import-open"));
    const importForm = screen.getByTestId("data-memory-import-form");
    const importInput = screen.getByTestId("data-memory-import-text") as HTMLTextAreaElement;
    const importSubmit = screen.getByTestId("data-memory-import-submit");
    expect(importInput.closest("[data-orientation='vertical']")).toBeTruthy();
    expect(importInput.disabled).toBe(false);
    expect(importSubmit.getAttribute("aria-busy")).toBe("false");
    assertCleanButtonIcon(importSubmit, { spinning: false });
    expect(importForm.querySelector("[data-orientation='vertical']")).toBeTruthy();

    // Return to root and drill into Reset Muse subview
    fireEvent.click(screen.getByTestId("data-subpage-back"));
    fireEvent.click(screen.getByTestId("data-reset-open"));
    const resetSubmit = screen.getByTestId("data-reset-submit");
    expect(resetSubmit.getAttribute("aria-busy")).toBe("false");
    assertCleanButtonIcon(resetSubmit, { spinning: false });
  });

  it("tracks busy Spinner, aria-busy, disabled import textarea, and duplicate clicks across all 4 DataControls actions", async () => {
    const memoryExportGate = deferred<Response>();
    const memoryImportGate = deferred<Response>();
    const exportAllGate = deferred<Response>();
    const resetGate = deferred<Response>();
    const counts = {
      memoryExport: 0,
      memoryImport: 0,
      exportAll: 0,
      reset: 0,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories/export" && method === "GET") {
          counts.memoryExport += 1;
          return memoryExportGate.promise;
        }
        if (url === "/api/memories/import" && method === "POST") {
          counts.memoryImport += 1;
          return memoryImportGate.promise;
        }
        if (url === "/api/data/export" && method === "GET") {
          counts.exportAll += 1;
          return exportAllGate.promise;
        }
        if (url === "/api/data/reset" && method === "POST") {
          counts.reset += 1;
          return resetGate.promise;
        }
        if (url === "/api/settings/memory" && method === "GET") {
          return jsonResponse({
            autoExtract: true,
            embedding: { provider: null, model: null, configured: false },
          });
        }
        if (url === "/api/settings/models" && method === "GET") {
          return jsonResponse({ providers: [], routes: {} });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <DataControlsPanel />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("data-memory-open"));
    fireEvent.click(screen.getByTestId("data-memory-import-open"));

    // 1. Memory export in-flight
    const memExportBtn = screen.getByTestId("data-memory-export") as HTMLButtonElement;
    fireEvent.click(memExportBtn);
    fireEvent.click(memExportBtn);
    await waitFor(() => expect(memExportBtn.getAttribute("aria-busy")).toBe("true"));
    expect(counts.memoryExport).toBe(1);
    expect(memExportBtn.disabled).toBe(true);
    assertCleanButtonIcon(memExportBtn, { spinning: true });
    expect((screen.getByTestId("data-memory-import-text") as HTMLTextAreaElement).disabled).toBe(
      true,
    );

    memoryExportGate.resolve(
      new Response("# Memory\n", {
        status: 200,
        headers: { "content-type": "text/markdown" },
      }),
    );
    await waitFor(() => expect(memExportBtn.getAttribute("aria-busy")).toBe("false"));
    assertCleanButtonIcon(memExportBtn, { spinning: false });
    expect(screen.getByTestId("data-controls-notice").textContent).toContain(
      "Memory library exported",
    );

    // 2. Memory import in-flight
    const importText = screen.getByTestId("data-memory-import-text") as HTMLTextAreaElement;
    fireEvent.change(importText, { target: { value: "# Fact\n- Owner uses Muse." } });
    const importSubmit = screen.getByTestId("data-memory-import-submit") as HTMLButtonElement;
    fireEvent.click(importSubmit);
    fireEvent.click(importSubmit);
    await waitFor(() => expect(importSubmit.getAttribute("aria-busy")).toBe("true"));
    expect(counts.memoryImport).toBe(1);
    expect(importSubmit.disabled).toBe(true);
    expect(importText.disabled).toBe(true);
    assertCleanButtonIcon(importSubmit, { spinning: true });
    expect(importSubmit.textContent).toContain("Importing…");

    memoryImportGate.resolve(jsonResponse({ imported: 1, skipped: 0, total: 1 }));
    await waitFor(() => expect(screen.queryByTestId("data-memory-import-form")).toBeNull());
    expect(screen.getByTestId("data-controls-notice").textContent).toContain(
      "Imported 1 memories",
    );

    // 3. Export all in-flight from root
    fireEvent.click(screen.getByTestId("data-subpage-back"));
    const exportAllBtn = screen.getByTestId("data-export-all") as HTMLButtonElement;
    fireEvent.click(exportAllBtn);
    fireEvent.click(exportAllBtn);
    await waitFor(() => expect(exportAllBtn.getAttribute("aria-busy")).toBe("true"));
    expect(counts.exportAll).toBe(1);
    expect(exportAllBtn.disabled).toBe(true);
    expect(exportAllBtn.textContent).toContain("Exporting…");
    assertCleanButtonIcon(exportAllBtn, { spinning: true });

    exportAllGate.resolve(jsonResponse(makeExportBundle()));
    await waitFor(() => expect(exportAllBtn.getAttribute("aria-busy")).toBe("false"));
    expect(screen.getByTestId("data-controls-notice").textContent).toContain("Exported 1 chats");

    // 4. Reset Muse in-flight in Reset subview
    fireEvent.click(screen.getByTestId("data-reset-open"));
    const confirmInput = screen.getByTestId("data-reset-confirmation") as HTMLInputElement;
    fireEvent.change(confirmInput, { target: { value: "RESET" } });
    const resetBtn = screen.getByTestId("data-reset-submit") as HTMLButtonElement;
    fireEvent.click(resetBtn);
    fireEvent.click(resetBtn);
    await waitFor(() => expect(resetBtn.getAttribute("aria-busy")).toBe("true"));
    expect(counts.reset).toBe(1);
    expect(resetBtn.disabled).toBe(true);
    expect(confirmInput.disabled).toBe(true);
    expect(resetBtn.textContent).toContain("Resetting…");
    assertCleanButtonIcon(resetBtn, { spinning: true });

    resetGate.resolve(jsonResponse(makeResetResponse()));
    await waitFor(() => expect(resetBtn.getAttribute("aria-busy")).toBe("false"));
    expect(confirmInput.value).toBe("");
    expect(screen.getByTestId("data-controls-notice").textContent).toContain("Muse was reset");
  });

  it("guards SandboxResetPanel double clicks and renders aria-busy Spinner", async () => {
    const sandboxGate = deferred<Response>();
    let sandboxCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/sandbox/reset" && init?.method === "POST") {
          sandboxCalls += 1;
          return sandboxGate.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <DataControlsPanel />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("data-reset-open"));
    fireEvent.click(screen.getByTestId("sandbox-reset-toggle"));
    const submit = screen.getByTestId("sandbox-reset-submit") as HTMLButtonElement;
    expect(submit.getAttribute("aria-busy")).toBe("false");
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(submit.getAttribute("aria-busy")).toBe("true"));
    expect(sandboxCalls).toBe(1);
    expect(submit.disabled).toBe(true);
    assertCleanButtonIcon(submit, { spinning: true });

    sandboxGate.resolve(jsonResponse(makeSandboxResetResponse()));
    await waitFor(() => expect(submit.getAttribute("aria-busy")).toBe("false"));
    assertCleanButtonIcon(submit, { spinning: false });
  });

  it("renders Simplified Chinese busy labels for memory import, export, and reset", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const importGate = deferred<Response>();
    const exportGate = deferred<Response>();
    const resetGate = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/memories/import" && method === "POST") return importGate.promise;
        if (url === "/api/data/export" && method === "GET") return exportGate.promise;
        if (url === "/api/data/reset" && method === "POST") return resetGate.promise;
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <DataControlsPanel />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("data-memory-open"));
    fireEvent.click(screen.getByTestId("data-memory-import-open"));
    fireEvent.change(screen.getByTestId("data-memory-import-text"), {
      target: { value: "# 偏好\n- 使用中文" },
    });
    fireEvent.click(screen.getByTestId("data-memory-import-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("data-memory-import-submit").textContent).toContain("正在导入…"),
    );
    importGate.resolve(jsonResponse({ imported: 1, skipped: 0 }));
    await waitFor(() => expect(screen.queryByTestId("data-memory-import-form")).toBeNull());

    fireEvent.click(screen.getByTestId("data-subpage-back"));
    fireEvent.click(screen.getByTestId("data-export-all"));
    await waitFor(() =>
      expect(screen.getByTestId("data-export-all").textContent).toContain("正在导出…"),
    );
    exportGate.resolve(jsonResponse(makeExportBundle()));
    await waitFor(() =>
      expect(screen.getByTestId("data-export-all").getAttribute("aria-busy")).toBe("false"),
    );

    fireEvent.click(screen.getByTestId("data-reset-open"));
    fireEvent.change(screen.getByTestId("data-reset-confirmation"), {
      target: { value: "RESET" },
    });
    fireEvent.click(screen.getByTestId("data-reset-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("data-reset-submit").textContent).toContain("正在重置…"),
    );
    resetGate.resolve(jsonResponse(makeResetResponse()));
    await waitFor(() =>
      expect(screen.getByTestId("data-reset-submit").getAttribute("aria-busy")).toBe("false"),
    );
  });
});
