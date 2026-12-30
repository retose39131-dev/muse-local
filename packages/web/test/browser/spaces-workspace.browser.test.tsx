import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactDto, SpaceStateResponse } from "@muse/shared";
import { LibraryView } from "../../src/components/views/library-view";
import { LocaleProvider } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const SAMPLE_SPACE: ArtifactDto = {
  id: "space-pg-ha-1",
  title: "pg-ha 切换演练检查表 · 交互版",
  fileName: "pg-ha-switchover-checklist.html",
  kind: "code",
  mimeType: "text/html",
  size: 2048,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-30T10:00:00.000Z",
};

const SAMPLE_HTML = `<!doctype html>
<html>
<head><title>pg-ha 切换演练检查表</title></head>
<body style="min-height:1800px;background:#0f172a;color:#fff;padding:24px;">
  <h1>pg-ha 主备切换演练检查表</h1>
  <label><input id="step-1" type="checkbox" /> 确认备库复制延迟为 0</label>
</body>
</html>`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Muse Spaces thumbnails, persistent interactive workspace, and creation dialog (real browser)", () => {
  it("renders scrollbar-free scaled Space cover with clean metadata, persists checkbox state, and supports iterating & creating Spaces", async () => {
    let persistedState: Record<string, unknown> = {};
    let saveCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: [SAMPLE_SPACE] });
        }
        if (url === "/api/artifacts") {
          return jsonResponse({ artifacts: [SAMPLE_SPACE] });
        }
        if (url === `/api/artifacts/${SAMPLE_SPACE.id}/content`) {
          return new Response(SAMPLE_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        if (url === `/api/artifacts/${SAMPLE_SPACE.id}/state` && method === "GET") {
          const body: SpaceStateResponse = {
            artifactId: SAMPLE_SPACE.id,
            state: persistedState,
            updatedAt: saveCalls > 0 ? "2026-12-30T10:05:00.000Z" : null,
          };
          return jsonResponse(body);
        }
        if (url === `/api/artifacts/${SAMPLE_SPACE.id}/state` && method === "PUT") {
          const parsed: unknown =
            typeof init?.body === "string" ? JSON.parse(init.body) : null;
          if (isRecord(parsed) && isRecord(parsed.state)) {
            persistedState = parsed.state;
            saveCalls += 1;
          }
          const body: SpaceStateResponse = {
            artifactId: SAMPLE_SPACE.id,
            state: persistedState,
            updatedAt: "2026-12-30T10:05:00.000Z",
          };
          return jsonResponse(body);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <LibraryView filter="web" onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );

    // Scaled thumbnail hides native scrollbars and displays clean Space metadata (not "代码").
    const cardFrame = await screen.findByTestId("library-artifact-card-iframe");
    await waitFor(() => {
      expect(cardFrame.getAttribute("srcdoc")).toContain("data-muse-preview-lock");
      expect(cardFrame.getAttribute("scrolling")).toBe("no");
    });
    expect(screen.getByTestId("library-artifact-card-title").textContent).toBe(
      "pg-ha 切换演练检查表 · 交互版",
    );
    const meta = screen.getByTestId("library-artifact-card-meta").textContent ?? "";
    expect(meta).toContain("空间");
    expect(meta).not.toContain("代码");

    // Clicking the Space cover opens the wide interactive Space workspace with safe sandbox="allow-scripts".
    fireEvent.click(screen.getByTestId("library-artifact-card-open"));
    const modal = await screen.findByTestId("artifact-preview-modal");
    expect(modal).toBeTruthy();
    const workspaceFrame = await screen.findByTestId("artifact-preview-html");
    expect(workspaceFrame.getAttribute("sandbox")).toBe("allow-scripts");
    await waitFor(() =>
      expect(workspaceFrame.getAttribute("srcdoc")).toContain("data-muse-space-bridge"),
    );

    // Simulate Space bridge postMessage from sandboxed iframe -> persisted via PUT /api/artifacts/:id/state.
    const frameWindow =
      workspaceFrame instanceof HTMLIFrameElement
        ? workspaceFrame.contentWindow
        : null;
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frameWindow,
        data: {
          type: "muse:space-state",
          spaceId: SAMPLE_SPACE.id,
          state: { __controls: { "id:step-1": true } },
        },
      }),
    );
    await waitFor(() => expect(saveCalls).toBe(1));
    await waitFor(() =>
      expect(screen.getByTestId("space-save-status").textContent).toContain("已保存"),
    );

    // Toggle "Edit with Muse" side pane and submit an iteration request.
    fireEvent.click(screen.getByTestId("space-iterate-toggle"));
    const iterateInput = await screen.findByTestId("space-iterate-input");
    fireEvent.change(iterateInput, { target: { value: "增加回滚命令清单" } });
    fireEvent.click(screen.getByTestId("space-iterate-submit"));
    expect(onSendPrompt).toHaveBeenCalledWith(
      expect.stringContaining("pg-ha 切换演练检查表 · 交互版"),
    );
    expect(onSendPrompt).toHaveBeenCalledWith(
      expect.stringContaining("增加回滚命令清单"),
    );

    // Clicking "+ 创建空间" opens CreateSpaceDialog with templates.
    fireEvent.click(screen.getByTestId("library-create-button"));
    await screen.findByTestId("create-space-dialog");
    fireEvent.click(screen.getByTestId("create-space-template-checklist"));
    fireEvent.click(screen.getByTestId("create-space-submit"));
    expect(onSendPrompt).toHaveBeenCalledWith(
      expect.stringContaining("create_space"),
    );
  });
});
