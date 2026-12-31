import { useMemo, useRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  ChatMessageDto,
  ChatWidgetDto,
  MainChatStateResponse,
  SpaceActionInvokeResponse,
  SpaceStateResponse,
  ThreadDto,
} from "@muse/shared";
import { ChatWidgetCard } from "../../src/components/chat/chat-widget-card";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { usePinnedSpaces } from "../../src/hooks/use-pinned-spaces";
import { useSpaceState } from "../../src/hooks/use-space-state";
import { widgetsByMessage } from "../../src/lib/chat-artifacts";
import { LocaleProvider } from "../../src/lib/i18n";
import { injectSpaceRuntimeBridge } from "../../src/lib/space-bridge";
import { applyThreadRealtimeEvent } from "../../src/lib/thread-chat-reducer";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
  close() {
    this.readyState = 3;
  }
}

function SpaceBridgeHarness({
  artifactId,
  html,
}: {
  artifactId: string;
  html: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const { initialState, stateReady } = useSpaceState(artifactId, true, iframeRef);
  const srcDoc = useMemo(() => {
    if (!stateReady) return "";
    return injectSpaceRuntimeBridge(html, artifactId, initialState);
  }, [artifactId, html, initialState, stateReady]);

  if (!stateReady) return <div data-testid="space-loading">loading</div>;
  return (
    <iframe
      ref={iframeRef}
      data-testid="live-space-iframe"
      sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      title="Live Space"
    />
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
});

describe("Milestone 2: Live bidirectional Space bridge and inline Chat Widgets", () => {
  it("invokes a Space action from inside a mounted iframe, resolves with { ok, result, state }, and updates DOM without redundant state save", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const invokeCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let stateSaveCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-live-1/state" && method === "GET") {
          const body: SpaceStateResponse = {
            artifactId: "space-live-1",
            state: { count: 1 },
            updatedAt: "2026-12-31T00:00:00.000Z",
          };
          return jsonResponse(body);
        }
        if (url === "/api/artifacts/space-live-1/state" && method === "PUT") {
          stateSaveCalls += 1;
          return jsonResponse({
            artifactId: "space-live-1",
            state: {},
            updatedAt: "2026-12-31T00:00:01.000Z",
          });
        }
        if (
          url === "/api/artifacts/space-live-1/actions/report_completion" &&
          method === "POST"
        ) {
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          invokeCalls.push({ url, body });
          const response: SpaceActionInvokeResponse = {
            ok: true,
            artifactId: "space-live-1",
            action: "report_completion",
            invocationId: "inv-1",
            result: { recorded: true, label: "done" },
            state: { count: 2, lastActivity: "relax" },
            durationMs: 12,
            invokedAt: "2026-12-31T00:00:02.000Z",
          };
          return jsonResponse(response);
        }
        if (
          url === "/api/artifacts/space-live-1/actions/failing_action" &&
          method === "POST"
        ) {
          return jsonResponse(
            { error: { message: "Invalid input payload" } },
            400,
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const observations: Array<Record<string, unknown>> = [];
    const onProbe = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:probe") {
        observations.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onProbe);

    const spaceHtml = `<!doctype html>
<html>
<head><title>Live Space</title></head>
<body>
  <div id="status">pending</div>
  <script>
    (async function () {
      const stateEvents = [];
      window.museSpace.onStateChange(function (next) {
        stateEvents.push(next);
      });
      const res = await window.museSpace.invokeAction("report_completion", {
        label: "done",
        activity: "relax"
      });
      let rejectedError = null;
      try {
        await window.museSpace.invokeAction("failing_action", {});
      } catch (err) {
        rejectedError = err && err.message ? err.message : String(err);
      }
      document.getElementById("status").textContent =
        res.ok + ":" + res.result.label + ":" + res.state.lastActivity + ":" + window.museSpace.getState().count;
      window.parent.postMessage({
        type: "test:probe",
        domText: document.getElementById("status").textContent,
        res: res,
        rejectedError: rejectedError,
        stateCount: stateEvents.length,
        latestState: window.museSpace.getState()
      }, "*");
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-live-1" html={spaceHtml} />
        </LocaleProvider>,
      );

      await screen.findByTestId("live-space-iframe");

      await waitFor(() => expect(observations).toHaveLength(1));
      expect(invokeCalls).toEqual([
        {
          url: "/api/artifacts/space-live-1/actions/report_completion",
          body: {
            input: { label: "done", activity: "relax" },
            caller: "space_ui",
          },
        },
      ]);
      expect(observations[0]).toMatchObject({
        domText: "true:done:relax:2",
        res: {
          ok: true,
          result: { recorded: true, label: "done" },
          state: { count: 2, lastActivity: "relax" },
        },
        rejectedError: "Invalid input payload",
        stateCount: 1,
        latestState: { count: 2, lastActivity: "relax" },
      });

      // Wait past the 180ms state-save debounce to ensure no redundant PUT /state fired.
      await new Promise((resolve) => setTimeout(resolve, 260));
      expect(stateSaveCalls).toBe(0);
    } finally {
      window.removeEventListener("message", onProbe);
    }
  });

  it("pushes realtime space.action.invoked and space.state.updated events into a mounted Space iframe without remounting", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts/space-live-2/state") {
          return jsonResponse({
            artifactId: "space-live-2",
            state: { mode: "idle" },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const probes: Array<Record<string, unknown>> = [];
    const onProbe = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:live-probe") {
        probes.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onProbe);

    const spaceHtml = `<!doctype html>
<html>
<head><title>Live Realtime Space</title></head>
<body>
  <input id="done-flag" type="checkbox" />
  <div id="live-out">waiting</div>
  <script>
    (function () {
      var bootToken = "boot-" + Math.random().toString(36).slice(2, 8);
      var stateHits = 0;
      window.museSpace.onStateChange(function (next) {
        stateHits += 1;
        window.parent.postMessage({
          type: "test:live-probe",
          kind: "state",
          bootToken: bootToken,
          stateHits: stateHits,
          state: next,
          checked: document.getElementById("done-flag").checked
        }, "*");
      });
      window.museSpace.onAction(function (payload) {
        document.getElementById("live-out").textContent =
          payload.action + ":" + payload.caller + ":" + window.museSpace.getState().mode;
        window.parent.postMessage({
          type: "test:live-probe",
          kind: "action",
          bootToken: bootToken,
          domText: document.getElementById("live-out").textContent,
          payload: payload,
          currentState: window.museSpace.getState(),
          checked: document.getElementById("done-flag").checked
        }, "*");
      });
      window.parent.postMessage({ type: "test:live-probe", kind: "ready", bootToken: bootToken }, "*");
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-live-2" html={spaceHtml} />
        </LocaleProvider>,
      );

      const frame = await screen.findByTestId("live-space-iframe");
      await waitFor(() =>
        expect(probes.some((entry) => entry.kind === "ready")).toBe(true),
      );
      const bootToken = probes.find((entry) => entry.kind === "ready")?.bootToken;
      expect(typeof bootToken).toBe("string");

      await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
      const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

      // Unrelated Space event must be ignored.
      socket.emit({
        type: "space.action.invoked",
        artifactId: "other-space",
        action: "noop",
        caller: "agent",
        invocationId: "inv-other",
        input: {},
        result: {},
        state: { mode: "wrong" },
        invokedAt: "2026-12-31T00:01:00.000Z",
      });

      // Matching space.action.invoked pushes live into mounted iframe without remount.
      socket.emit({
        type: "space.action.invoked",
        artifactId: "space-live-2",
        action: "start_timer",
        caller: "agent",
        invocationId: "inv-2",
        input: { minutes: 25 },
        result: { started: true },
        state: { mode: "focus", __controls: { "id:done-flag": true } },
        invokedAt: "2026-12-31T00:01:05.000Z",
      });

      await waitFor(() =>
        expect(probes.some((entry) => entry.kind === "action")).toBe(true),
      );
      const actionProbe = probes.find((entry) => entry.kind === "action")!;
      expect(actionProbe).toMatchObject({
        bootToken,
        domText: "start_timer:agent:focus",
        checked: true,
        currentState: { mode: "focus", __controls: { "id:done-flag": true } },
        payload: {
          action: "start_timer",
          caller: "agent",
          invocationId: "inv-2",
          input: { minutes: 25 },
          result: { started: true },
        },
      });
      // Same iframe instance (no remount).
      expect(screen.getByTestId("live-space-iframe")).toBe(frame);

      // Matching space.state.updated pushes muse:space-state-sync live.
      socket.emit({
        type: "space.state.updated",
        artifactId: "space-live-2",
        state: { mode: "break", __controls: { "id:done-flag": false } },
        updatedAt: "2026-12-31T00:02:00.000Z",
      });

      await waitFor(() =>
        expect(
          probes.some(
            (entry) =>
              entry.kind === "state" &&
              (entry.state as Record<string, unknown>)?.mode === "break",
          ),
        ).toBe(true),
      );
      const syncProbe = probes.find(
        (entry) =>
          entry.kind === "state" &&
          (entry.state as Record<string, unknown>)?.mode === "break",
      )!;
      expect(syncProbe).toMatchObject({
        bootToken,
        checked: false,
      });
    } finally {
      window.removeEventListener("message", onProbe);
    }
  });

  it("sorts pinned Spaces by ascending numeric sortOrder before unsorted Spaces with createdAt-desc and list-order tie breaks", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const makeSpace = (
      id: string,
      overrides: Partial<ArtifactDto> = {},
    ): ArtifactDto => ({
      id,
      title: id,
      fileName: `${id}.html`,
      kind: "code",
      mimeType: "text/html",
      size: 512,
      threadId: "main",
      runId: null,
      pinned: true,
      createdAt: "2026-12-30T10:00:00.000Z",
      ...overrides,
    });

    const artifacts: ArtifactDto[] = [
      makeSpace("unsorted-old-first", { createdAt: "2026-12-28T08:00:00.000Z" }),
      makeSpace("order-30", { sortOrder: 30, createdAt: "2026-12-25T08:00:00.000Z" }),
      makeSpace("unpinned", { pinned: false, sortOrder: 0 }),
      makeSpace("order-20-older", { sortOrder: 20, createdAt: "2026-12-29T08:00:00.000Z" }),
      makeSpace("unsorted-newest", { createdAt: "2026-12-31T08:00:00.000Z" }),
      makeSpace("order-10", { sortOrder: 10, createdAt: "2026-12-20T08:00:00.000Z" }),
      makeSpace("order-20-newer", { sortOrder: 20, createdAt: "2026-12-30T08:00:00.000Z" }),
      makeSpace("unsorted-old-second", { createdAt: "2026-12-28T08:00:00.000Z" }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/artifacts") {
          return jsonResponse({ artifacts });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    function PinnedSpacesProbe() {
      const { pinnedSpaces, loaded } = usePinnedSpaces();
      if (!loaded) return null;
      return (
        <ul data-testid="pinned-spaces-order">
          {pinnedSpaces.map((space) => (
            <li key={space.id} data-testid="pinned-space-item">
              {space.id}
            </li>
          ))}
        </ul>
      );
    }

    render(
      <LocaleProvider>
        <PinnedSpacesProbe />
      </LocaleProvider>,
    );

    await screen.findByTestId("pinned-spaces-order");
    const ids = screen
      .getAllByTestId("pinned-space-item")
      .map((el) => el.textContent);

    expect(ids).toEqual([
      "order-10",
      "order-20-newer",
      "order-20-older",
      "order-30",
      "unsorted-newest",
      "unsorted-old-first",
      "unsorted-old-second",
    ]);
  });

  it("renders ChatWidgetCard strictly sandboxed, clamps fail-closed muse:widget-resize to 120..720, ignores spoofed messages, toggles height, and fires onDelete", async () => {
    const onDelete = vi.fn();
    const widget: ChatWidgetDto = {
      id: "widget-chart-1",
      threadId: "main",
      runId: "run-1",
      messageId: 10,
      title: "Latency Breakdown",
      caption: "P50 / P95 across regions",
      html: `<!doctype html>
<html>
<head><title>Widget</title></head>
<body>
  <div id="content">Widget Loaded</div>
  <script>
    window.addEventListener("message", function (ev) {
      if (ev.data && ev.data.type === "test:trigger-resize") {
        window.museWidget.setHeight(ev.data.height);
      }
    });
    window.museWidget.setHeight(480);
  </script>
</body>
</html>`,
      height: 300,
      kind: "html",
      createdAt: "2026-12-31T00:00:00.000Z",
    };

    render(
      <LocaleProvider>
        <ChatWidgetCard widget={widget} onDelete={onDelete} />
      </LocaleProvider>,
    );

    const card = screen.getByTestId("chat-widget-card");
    expect(card.getAttribute("data-widget-id")).toBe("widget-chart-1");
    expect(screen.getByTestId("chat-widget-title").textContent).toBe(
      "Latency Breakdown",
    );
    expect(screen.getByTestId("chat-widget-caption").textContent).toBe(
      "P50 / P95 across regions",
    );

    const iframe = screen.getByTestId("chat-widget-iframe") as HTMLIFrameElement;
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");

    // Auto-invoked window.museWidget.setHeight(480) inside sandboxed iframe updates height.
    await waitFor(() => expect(iframe.style.height).toBe("480px"));

    // Spoofed message from wrong source (window itself) must be ignored.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: {
          type: "muse:widget-resize",
          widgetId: "widget-chart-1",
          height: 600,
        },
      }),
    );
    expect(iframe.style.height).toBe("480px");

    // Spoofed message from iframe window with wrong widgetId must be ignored.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: iframe.contentWindow,
        data: {
          type: "muse:widget-resize",
          widgetId: "widget-other",
          height: 600,
        },
      }),
    );
    expect(iframe.style.height).toBe("480px");

    // Clamp below MIN_CHAT_WIDGET_HEIGHT (120).
    iframe.contentWindow?.postMessage(
      { type: "test:trigger-resize", height: 40 },
      "*",
    );
    await waitFor(() => expect(iframe.style.height).toBe("120px"));

    // Clamp above MAX_CHAT_WIDGET_HEIGHT (720).
    iframe.contentWindow?.postMessage(
      { type: "test:trigger-resize", height: 2400 },
      "*",
    );
    await waitFor(() => expect(iframe.style.height).toBe("720px"));

    // Return to 320px then toggle expand -> 720px -> collapse -> 320px.
    iframe.contentWindow?.postMessage(
      { type: "test:trigger-resize", height: 320 },
      "*",
    );
    await waitFor(() => expect(iframe.style.height).toBe("320px"));

    const toggleButton = screen.getByTestId("chat-widget-toggle-expand");
    fireEvent.click(toggleButton);
    expect(iframe.style.height).toBe("720px");
    fireEvent.click(toggleButton);
    expect(iframe.style.height).toBe("320px");

    // Delete button triggers callback cleanly.
    fireEvent.click(screen.getByTestId("chat-widget-delete"));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("wires widgetsByMessage, thread realtime widget events, and MainChatView inline widget rendering & deletion", async () => {
    const NOW = "2026-12-31T01:00:00.000Z";
    const thread: ThreadDto = {
      id: "main",
      kind: "main",
      title: "Main Chat",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const messages: ChatMessageDto[] = [
      {
        id: 1,
        threadId: "main",
        role: "owner",
        content: "Show chart",
        status: "complete",
        runId: "run-1",
        inputTokens: 0,
        outputTokens: 0,
        options: [],
        selectedOption: null,
        selectedOptionAt: null,
        replyToMessageId: null,
        replyTo: null,
        reactions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 2,
        threadId: "main",
        role: "assistant",
        content: "Working...",
        status: "complete",
        runId: "run-1",
        inputTokens: 10,
        outputTokens: 10,
        options: [],
        selectedOption: null,
        selectedOptionAt: null,
        replyToMessageId: null,
        replyTo: null,
        reactions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 3,
        threadId: "main",
        role: "assistant",
        content: "Here is your dashboard.",
        status: "complete",
        runId: "run-1",
        inputTokens: 20,
        outputTokens: 30,
        options: [],
        selectedOption: null,
        selectedOptionAt: null,
        replyToMessageId: null,
        replyTo: null,
        reactions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const directWidget: ChatWidgetDto = {
      id: "w-direct",
      threadId: "main",
      runId: "run-1",
      messageId: 2,
      title: "Direct Widget",
      caption: null,
      html: "<div>Direct</div>",
      height: 220,
      kind: "html",
      createdAt: NOW,
    };
    const runFallbackWidget: ChatWidgetDto = {
      id: "w-run",
      threadId: "main",
      runId: "run-1",
      messageId: null,
      title: "Run Fallback Widget",
      caption: "Attached to last assistant message",
      html: "<div>Fallback</div>",
      height: 240,
      kind: "html",
      createdAt: NOW,
    };

    // 1. Unit seam: widgetsByMessage prefers explicit assistant messageId, else last assistant message for runId.
    const grouped = widgetsByMessage(messages, [directWidget, runFallbackWidget]);
    expect(grouped.get(2)?.map((w) => w.id)).toEqual(["w-direct"]);
    expect(grouped.get(3)?.map((w) => w.id)).toEqual(["w-run"]);
    expect(grouped.get(1)).toBeUndefined();

    // 2. Unit seam: applyThreadRealtimeEvent upserts widget.created and removes widget.deleted.
    const baseState: MainChatStateResponse = {
      thread,
      messages,
      activeRun: null,
      latestRun: null,
      approvals: [],
      artifacts: [],
      widgets: [directWidget],
    };
    const added = applyThreadRealtimeEvent(baseState, {
      type: "widget.created",
      threadId: "main",
      widget: runFallbackWidget,
    });
    expect(added.widgets?.map((w) => w.id)).toEqual(["w-direct", "w-run"]);

    const updated = applyThreadRealtimeEvent(added, {
      type: "widget.created",
      threadId: "main",
      widget: { ...runFallbackWidget, title: "Updated Widget" },
    });
    expect(updated.widgets?.find((w) => w.id === "w-run")?.title).toBe(
      "Updated Widget",
    );

    const removed = applyThreadRealtimeEvent(updated, {
      type: "widget.deleted",
      threadId: "main",
      widgetId: "w-direct",
    });
    expect(removed.widgets?.map((w) => w.id)).toEqual(["w-run"]);

    // 3. Full MainChatView seam: renders initial + realtime widgets and deletes via DELETE /api/widgets/:id.
    let currentWidgets: ChatWidgetDto[] = [runFallbackWidget];
    const deleteCalls: string[] = [];

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/threads/main" && method === "GET") {
          return jsonResponse({
            thread,
            messages,
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
            widgets: currentWidgets,
          });
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({
            browser: {
              available: false,
              activeRunId: null,
              activeThreadId: null,
              url: "",
              title: "",
              takeoverLocked: false,
              takeoverThreadId: null,
              takeoverRunId: null,
              tabs: [],
              vncPath: "/api/browser/vnc",
            },
          });
        }
        const delMatch = url.match(/^\/api\/widgets\/([^/]+)$/);
        if (delMatch && method === "DELETE") {
          const widgetId = decodeURIComponent(delMatch[1]!);
          deleteCalls.push(widgetId);
          currentWidgets = currentWidgets.filter((item) => item.id !== widgetId);
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" ownerName="Owner" />
      </LocaleProvider>,
    );

    await screen.findByTestId("chat-widget-card");
    expect(screen.getByTestId("chat-widget-title").textContent).toBe(
      "Run Fallback Widget",
    );

    // Realtime widget.created adds a second card live.
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
    const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    currentWidgets = [...currentWidgets, directWidget];
    socket.emit({
      type: "widget.created",
      threadId: "main",
      widget: directWidget,
    });

    await waitFor(() =>
      expect(screen.getAllByTestId("chat-widget-card")).toHaveLength(2),
    );

    // Clicking delete on the first widget card calls DELETE /api/widgets/:id and refreshes list.
    const deleteButtons = screen.getAllByTestId("chat-widget-delete");
    fireEvent.click(deleteButtons[0]!);
    await waitFor(() => expect(deleteCalls).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-widget-card")).toHaveLength(1),
    );

    // Realtime widget.deleted removes the remaining widget card live.
    const remainingId = screen
      .getByTestId("chat-widget-card")
      .getAttribute("data-widget-id")!;
    socket.emit({
      type: "widget.deleted",
      threadId: "main",
      widgetId: remainingId,
    });
    await waitFor(() =>
      expect(screen.queryByTestId("chat-widget-card")).toBeNull(),
    );
  });
});
