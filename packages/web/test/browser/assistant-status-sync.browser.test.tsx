import { useEffect } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ActivitiesResponse,
  AssistantStatusResponse,
  RealtimeEvent,
  RunDto,
} from "@muse/shared";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { LocaleProvider } from "../../src/lib/i18n";

const realtimeListeners = new Set<(event: RealtimeEvent) => void>();

vi.mock("../../src/hooks/use-realtime-events", () => ({
  useRealtimeEvents: (
    types: readonly string[],
    handler: (event: RealtimeEvent) => void,
  ) => {
    useEffect(() => {
      const wrapped = (event: RealtimeEvent) => {
        if (types.includes(event.type)) handler(event);
      };
      realtimeListeners.add(wrapped);
      return () => {
        realtimeListeners.delete(wrapped);
      };
    });
  },
}));

function emitRealtime(event: RealtimeEvent) {
  for (const listener of realtimeListeners) {
    listener(event);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  realtimeListeners.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AssistantDrawer status synchronization (real browser)", () => {
  it("resets header status from Working to Connected immediately when the active Run completes over WebSocket", async () => {
    let statusState: AssistantStatusResponse = {
      status: "working",
      profile: {
        name: "Phoenix",
        locale: "zh-CN",
        avatar: { kind: "preset", preset: "phoenix", url: null },
        updatedAt: "2026-12-30T00:00:00.000Z",
      },
      activeRunCount: 1,
      pendingApprovalCount: 0,
      updatedAt: "2026-12-30T00:00:00.000Z",
    };

    const runningActivities: ActivitiesResponse = {
      groups: [
        {
          date: "2026-12-30",
          activities: [
            {
              runId: "run-live-1",
              threadId: "main",
              threadTitle: null,
              title: "整理思源笔记",
              activitySummary: null,
              summary: null,
              status: "running",
              statusPhrase: "正在思考...",
              runKind: "chat",
              routineId: null,
              inputTokens: 0,
              outputTokens: 0,
              createdAt: "2026-12-30T10:00:00.000Z",
              startedAt: "2026-12-30T10:00:00.000Z",
              completedAt: null,
            },
          ],
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/assistant/status") return jsonResponse(statusState);
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) return jsonResponse(runningActivities);
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/settings/owner") return jsonResponse({ timezone: "Asia/Shanghai" });
        if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
        if (url.startsWith("/api/sentinel/approvals")) return jsonResponse({ approvals: [] });
        if (url === "/api/system/overview") {
          return jsonResponse({
            service: "muse-control",
            version: "0.1.0",
            owner: { id: 1, createdAt: "2026-12-30T00:00:00.000Z" },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.1.0", latencyMs: 4 },
            assistant: { status: statusState.status, profile: statusState.profile },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onStatusChange = vi.fn();
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={vi.fn()} onStatusChange={onStatusChange} />
      </LocaleProvider>,
    );

    // Initially displays live running phrase.
    const liveTask = await screen.findByTestId("assistant-live-task");
    expect(liveTask.textContent).toContain("正在思考...");

    // Run finishes in the Control Plane and emits run.updated -> completed.
    statusState = {
      ...statusState,
      status: "connected",
      activeRunCount: 0,
    };
    const completedRun: RunDto = {
      id: "run-live-1",
      threadId: "main",
      title: "整理思源笔记",
      activitySummary: "已完成整理",
      statusPhrase: null,
      summary: "已完成整理",
      status: "completed",
      triggerMessageId: 1,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 100,
      outputTokens: 50,
      createdAt: "2026-12-30T10:00:00.000Z",
      startedAt: "2026-12-30T10:00:00.000Z",
      completedAt: "2026-12-30T10:00:10.000Z",
      steps: [],
    };
    emitRealtime({
      type: "run.updated",
      threadId: "main",
      run: completedRun,
    });

    // Header MUST reset to Connected instead of getting stuck showing orange dot "正在工作".
    await waitFor(() => {
      const statusEl = screen.getByTestId("assistant-status");
      expect(statusEl.getAttribute("data-status")).toBe("connected");
      expect(statusEl.textContent).toContain("已连接");
      expect(statusEl.textContent).not.toContain("正在工作");
    });
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "connected", activeRunCount: 0 }),
    );
  });
});
