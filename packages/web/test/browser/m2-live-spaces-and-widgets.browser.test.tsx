import { useMemo, useRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  comparePinnedSpaces,
  type ArtifactDto,
  type ChatMessageDto,
  type ChatWidgetDto,
  type MainChatStateResponse,
  type SpaceActionInvokeResponse,
  type SpaceStateResponse,
  type ThreadDto,
} from "@muse/shared";
import { ChatWidgetCard } from "../../src/components/chat/chat-widget-card";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { usePinnedSpaces } from "../../src/hooks/use-pinned-spaces";
import { useSpaceState } from "../../src/hooks/use-space-state";
import {
  partitionWidgetsForMessages,
  widgetsByMessage,
} from "../../src/lib/chat-artifacts";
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
  window.localStorage.clear();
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

    // Verify shared comparePinnedSpaces uses Date.parse (timezone-aware) and id.localeCompare tie-break.
    const tzSorted = [
      { id: "space-b", createdAt: "2026-12-30T12:00:00+02:00" }, // 10:00Z
      { id: "space-a", createdAt: "2026-12-30T12:00:00+02:00" }, // 10:00Z (same instant, smaller id)
      { id: "space-newer-utc", createdAt: "2026-12-30T11:00:00Z" }, // 11:00Z (newer despite smaller lexical string)
    ].sort(comparePinnedSpaces);
    expect(tzSorted.map((item) => item.id)).toEqual([
      "space-newer-utc",
      "space-a",
      "space-b",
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

  it("propagates exact HTTP 422 SpaceActionInvokeResponse error string to window.museSpace.invokeAction", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-422/state" && method === "GET") {
          return jsonResponse({
            artifactId: "space-422",
            state: { count: 1 },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        if (
          url === "/api/artifacts/space-422/actions/validate_item" &&
          method === "POST"
        ) {
          const response: SpaceActionInvokeResponse = {
            ok: false,
            artifactId: "space-422",
            action: "validate_item",
            invocationId: "inv-422",
            result: null,
            error: "Custom validation failed",
            durationMs: 7,
            invokedAt: "2026-12-31T00:00:02.000Z",
          };
          return jsonResponse(response, 422);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const probes: Array<Record<string, unknown>> = [];
    const onProbe = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:422-probe") {
        probes.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onProbe);

    const spaceHtml = `<!doctype html>
<html>
<head><title>422 Action Space</title></head>
<body>
  <script>
    (async function () {
      let rejectedError = null;
      try {
        await window.museSpace.invokeAction("validate_item", { name: "" });
      } catch (err) {
        rejectedError = err && err.message ? err.message : String(err);
      }
      window.parent.postMessage({ type: "test:422-probe", rejectedError: rejectedError }, "*");
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-422" html={spaceHtml} />
        </LocaleProvider>,
      );

      await waitFor(() => expect(probes).toHaveLength(1));
      expect(probes[0]?.rejectedError).toBe("Custom validation failed");
    } finally {
      window.removeEventListener("message", onProbe);
    }
  });

  it("ignores WebSocket self-echo of space.state.updated so live typing is never clobbered while still syncing true external updates", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const savedStates: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-echo/state" && method === "GET") {
          return jsonResponse({
            artifactId: "space-echo",
            state: { __controls: { "id:note": "" } },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        if (url === "/api/artifacts/space-echo/state" && method === "PUT") {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            state?: Record<string, unknown>;
          };
          if (parsed.state) savedStates.push(parsed.state);
          return jsonResponse({
            artifactId: "space-echo",
            state: parsed.state ?? {},
            updatedAt: "2026-12-31T00:00:01.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const probes: Array<Record<string, unknown>> = [];
    const onProbe = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:echo-probe") {
        probes.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onProbe);

    const spaceHtml = `<!doctype html>
<html>
<head><title>Typing Space</title></head>
<body>
  <input id="note" type="text" value="" />
  <script>
    (function () {
      var input = document.getElementById("note");
      window.addEventListener("message", function (ev) {
        if (!ev.data) return;
        if (ev.data.type === "test:type") {
          input.focus();
          input.value = ev.data.value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          window.parent.postMessage({ type: "test:echo-probe", kind: "typed", value: input.value }, "*");
        }
        if (ev.data.type === "test:blur") {
          input.blur();
          window.parent.postMessage({ type: "test:echo-probe", kind: "blurred", value: input.value }, "*");
        }
        if (ev.data.type === "test:read") {
          window.parent.postMessage({ type: "test:echo-probe", kind: "read", tag: ev.data.tag, value: input.value }, "*");
        }
      });
      window.parent.postMessage({ type: "test:echo-probe", kind: "ready" }, "*");
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-echo" html={spaceHtml} />
        </LocaleProvider>,
      );

      const frame = (await screen.findByTestId(
        "live-space-iframe",
      )) as HTMLIFrameElement;
      await waitFor(() =>
        expect(probes.some((p) => p.kind === "ready")).toBe(true),
      );
      await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
      const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

      // 1. User types "hello" and lets the first PUT flush.
      frame.contentWindow?.postMessage({ type: "test:type", value: "hello" }, "*");
      await waitFor(() => expect(savedStates.length).toBe(1));
      expect(savedStates[0]).toEqual({ __controls: { "id:note": "hello" } });

      // 2. Before the WS self-echo for "hello" arrives, user keeps typing "hello world".
      frame.contentWindow?.postMessage(
        { type: "test:type", value: "hello world" },
        "*",
      );
      await waitFor(() =>
        expect(
          probes.some((p) => p.kind === "typed" && p.value === "hello world"),
        ).toBe(true),
      );

      // 3. Delayed WS self-echo of the first save ("hello") arrives — MUST NOT clobber "hello world"!
      socket.emit({
        type: "space.state.updated",
        artifactId: "space-echo",
        state: { __controls: { "id:note": "hello" } },
        updatedAt: "2026-12-31T00:00:01.000Z",
      });

      frame.contentWindow?.postMessage(
        { type: "test:read", tag: "after-echo" },
        "*",
      );
      await waitFor(() =>
        expect(probes.some((p) => p.tag === "after-echo")).toBe(true),
      );
      expect(probes.find((p) => p.tag === "after-echo")?.value).toBe(
        "hello world",
      );

      // 4. The newer debounced save for "hello world" still flushes cleanly (was NOT cleared by self-echo!).
      await waitFor(() => expect(savedStates.length).toBe(2));
      expect(savedStates[1]).toEqual({
        __controls: { "id:note": "hello world" },
      });

      // 5. After blurring, a true external space.state.updated from another tab syncs cleanly into the input.
      frame.contentWindow?.postMessage({ type: "test:blur" }, "*");
      await waitFor(() =>
        expect(probes.some((p) => p.kind === "blurred")).toBe(true),
      );
      socket.emit({
        type: "space.state.updated",
        artifactId: "space-echo",
        state: { __controls: { "id:note": "external-update" } },
        updatedAt: "2026-12-31T00:00:05.000Z",
      });
      await waitFor(async () => {
        frame.contentWindow?.postMessage(
          { type: "test:read", tag: "after-external" },
          "*",
        );
        const latest = [...probes]
          .reverse()
          .find((p) => p.tag === "after-external");
        expect(latest?.value).toBe("external-update");
      });
    } finally {
      window.removeEventListener("message", onProbe);
    }
  });

  it("buffers early WS space.action.invoked arriving before iframe mounts and delivers it once muse:space-ready fires", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);

    let resolveInitialState: ((res: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-early/state" && method === "GET") {
          return new Promise<Response>((resolve) => {
            resolveInitialState = resolve;
          });
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const probes: Array<Record<string, unknown>> = [];
    const readyMessages: Array<Record<string, unknown>> = [];
    const onMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:early-probe") {
        probes.push(event.data as Record<string, unknown>);
      }
      if (event.data && event.data.type === "muse:space-ready") {
        readyMessages.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onMessage);

    const spaceHtml = `<!doctype html>
<html>
<head><title>Early WS Space</title></head>
<body>
  <script>
    (function () {
      window.museSpace.onAction(function (payload) {
        window.parent.postMessage({
          type: "test:early-probe",
          action: payload.action,
          invocationId: payload.invocationId,
          result: payload.result,
          state: window.museSpace.getState()
        }, "*");
      });
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-early" html={spaceHtml} />
        </LocaleProvider>,
      );

      // Wait for WS subscription and GET /state to be in flight while iframe is NOT mounted yet.
      await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
      await waitFor(() => expect(resolveInitialState).not.toBeNull());
      expect(screen.queryByTestId("live-space-iframe")).toBeNull();

      // Emit early space.action.invoked BEFORE GET /state resolves and BEFORE iframe mounts!
      const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
      socket.emit({
        type: "space.action.invoked",
        artifactId: "space-early",
        action: "seed_timer",
        caller: "agent",
        invocationId: "inv-early-1",
        input: { minutes: 15 },
        result: { seeded: true },
        state: { mode: "seeded", minutes: 15 },
        invokedAt: "2026-12-31T00:00:05.000Z",
      });

      // Now resolve stale initial GET /state.
      resolveInitialState!(
        jsonResponse({
          artifactId: "space-early",
          state: { mode: "stale", minutes: 0 },
          updatedAt: "2026-12-31T00:00:00.000Z",
        }),
      );

      await screen.findByTestId("live-space-iframe");
      await waitFor(() => expect(readyMessages.length).toBeGreaterThanOrEqual(1));
      expect(readyMessages[0]).toMatchObject({
        type: "muse:space-ready",
        spaceId: "space-early",
      });

      await waitFor(() => expect(probes).toHaveLength(1));
      expect(probes[0]).toMatchObject({
        action: "seed_timer",
        invocationId: "inv-early-1",
        result: { seeded: true },
        state: { mode: "seeded", minutes: 15 },
      });
    } finally {
      window.removeEventListener("message", onMessage);
    }
  });

  it("fires onStateChange at most once per action invocation across HTTP result, WS action echo, and identical WS state update", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let resolveSecondAction: ((res: Response) => void) | null = null;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-dedup/state" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              artifactId: "space-dedup",
              state: { step: 0 },
              updatedAt: "2026-12-31T00:00:00.000Z",
            }),
          );
        }
        if (
          url === "/api/artifacts/space-dedup/actions/step_one" &&
          method === "POST"
        ) {
          return Promise.resolve(
            jsonResponse({
              ok: true,
              artifactId: "space-dedup",
              action: "step_one",
              invocationId: "inv-dedup-1",
              result: { step: 1 },
              state: { step: 1 },
              durationMs: 5,
              invokedAt: "2026-12-31T00:00:01.000Z",
            }),
          );
        }
        if (
          url === "/api/artifacts/space-dedup/actions/step_two" &&
          method === "POST"
        ) {
          return new Promise<Response>((resolve) => {
            resolveSecondAction = resolve;
          });
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    const probes: Array<Record<string, unknown>> = [];
    const onProbe = (event: MessageEvent) => {
      if (event.data && event.data.type === "test:dedup-probe") {
        probes.push(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onProbe);

    const spaceHtml = `<!doctype html>
<html>
<head><title>Dedup Space</title></head>
<body>
  <script>
    (function () {
      var stateHistory = [];
      var actionHistory = [];
      window.museSpace.onStateChange(function (next) {
        stateHistory.push(next.step);
      });
      window.museSpace.onAction(function (payload) {
        actionHistory.push(payload.invocationId);
      });
      window.addEventListener("message", async function (ev) {
        if (!ev.data) return;
        if (ev.data.type === "test:run-step-one") {
          var res1 = await window.museSpace.invokeAction("step_one", {});
          window.parent.postMessage({
            type: "test:dedup-probe",
            kind: "step1-resolved",
            res: res1,
            stateHistory: stateHistory.slice(),
            actionHistory: actionHistory.slice()
          }, "*");
        }
        if (ev.data.type === "test:run-step-two") {
          var res2 = await window.museSpace.invokeAction("step_two", {});
          window.parent.postMessage({
            type: "test:dedup-probe",
            kind: "step2-resolved",
            res: res2,
            stateHistory: stateHistory.slice(),
            actionHistory: actionHistory.slice()
          }, "*");
        }
        if (ev.data.type === "test:snapshot") {
          window.parent.postMessage({
            type: "test:dedup-probe",
            kind: "snapshot",
            tag: ev.data.tag,
            stateHistory: stateHistory.slice(),
            actionHistory: actionHistory.slice()
          }, "*");
        }
      });
      window.parent.postMessage({ type: "test:dedup-probe", kind: "ready" }, "*");
    })();
  </script>
</body>
</html>`;

    try {
      render(
        <LocaleProvider>
          <SpaceBridgeHarness artifactId="space-dedup" html={spaceHtml} />
        </LocaleProvider>,
      );

      const frame = (await screen.findByTestId(
        "live-space-iframe",
      )) as HTMLIFrameElement;
      await waitFor(() =>
        expect(probes.some((p) => p.kind === "ready")).toBe(true),
      );
      await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
      const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

      // Ordering 1: HTTP result arrives first, then WS space.action.invoked echo + identical WS space.state.updated.
      frame.contentWindow?.postMessage({ type: "test:run-step-one" }, "*");
      await waitFor(() =>
        expect(probes.some((p) => p.kind === "step1-resolved")).toBe(true),
      );
      socket.emit({
        type: "space.action.invoked",
        artifactId: "space-dedup",
        action: "step_one",
        caller: "space_ui",
        invocationId: "inv-dedup-1",
        input: {},
        result: { step: 1 },
        state: { step: 1 },
        invokedAt: "2026-12-31T00:00:01.000Z",
      });
      socket.emit({
        type: "space.state.updated",
        artifactId: "space-dedup",
        state: { step: 1 },
        updatedAt: "2026-12-31T00:00:01.000Z",
      });
      await waitFor(() => {
        frame.contentWindow?.postMessage(
          { type: "test:snapshot", tag: "after-step1" },
          "*",
        );
        const snap = [...probes].reverse().find((p) => p.tag === "after-step1");
        expect(snap?.actionHistory).toEqual(["inv-dedup-1"]);
        expect(snap?.stateHistory).toEqual([1]);
      });

      // Ordering 2: WS space.action.invoked arrives BEFORE HTTP result resolves.
      frame.contentWindow?.postMessage({ type: "test:run-step-two" }, "*");
      await waitFor(() => expect(resolveSecondAction).not.toBeNull());
      socket.emit({
        type: "space.action.invoked",
        artifactId: "space-dedup",
        action: "step_two",
        caller: "space_ui",
        invocationId: "inv-dedup-2",
        input: {},
        result: { step: 2 },
        state: { step: 2 },
        invokedAt: "2026-12-31T00:00:02.000Z",
      });
      resolveSecondAction!(
        jsonResponse({
          ok: true,
          artifactId: "space-dedup",
          action: "step_two",
          invocationId: "inv-dedup-2",
          result: { step: 2 },
          state: { step: 2 },
          durationMs: 6,
          invokedAt: "2026-12-31T00:00:02.000Z",
        }),
      );
      await waitFor(() =>
        expect(probes.some((p) => p.kind === "step2-resolved")).toBe(true),
      );
      const step2 = probes.find((p) => p.kind === "step2-resolved")!;
      expect(step2.res).toMatchObject({
        ok: true,
        result: { step: 2 },
        state: { step: 2 },
      });
      expect(step2.stateHistory).toEqual([1, 2]);
    } finally {
      window.removeEventListener("message", onProbe);
    }
  });

  it("rejects non-null origin postMessage fail-closed in both Space bridge and ChatWidgetCard", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let saveCalls = 0;
    let actionCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/artifacts/space-origin/state" && method === "GET") {
          return jsonResponse({
            artifactId: "space-origin",
            state: { safe: true },
            updatedAt: "2026-12-31T00:00:00.000Z",
          });
        }
        if (url === "/api/artifacts/space-origin/state" && method === "PUT") {
          saveCalls += 1;
          return jsonResponse({
            artifactId: "space-origin",
            state: {},
            updatedAt: "2026-12-31T00:00:01.000Z",
          });
        }
        if (url.includes("/actions/") && method === "POST") {
          actionCalls += 1;
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const widget: ChatWidgetDto = {
      id: "widget-origin-1",
      threadId: "main",
      runId: "run-1",
      messageId: 10,
      title: "Origin Guard Widget",
      caption: null,
      html: "<div>Safe</div>",
      height: 260,
      kind: "html",
      createdAt: "2026-12-31T00:00:00.000Z",
    };

    render(
      <LocaleProvider>
        <SpaceBridgeHarness
          artifactId="space-origin"
          html="<!doctype html><html><body><div>Space</div></body></html>"
        />
        <ChatWidgetCard widget={widget} />
      </LocaleProvider>,
    );

    const spaceFrame = (await screen.findByTestId(
      "live-space-iframe",
    )) as HTMLIFrameElement;
    const widgetFrame = screen.getByTestId(
      "chat-widget-iframe",
    ) as HTMLIFrameElement;
    expect(widgetFrame.style.height).toBe("260px");

    // Non-"null" origins must be rejected even when source matches iframe.contentWindow.
    for (const badOrigin of ["https://evil.example", window.location.origin, ""]) {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: spaceFrame.contentWindow,
          origin: badOrigin,
          data: {
            type: "muse:space-state",
            spaceId: "space-origin",
            state: { hijacked: true },
          },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          source: spaceFrame.contentWindow,
          origin: badOrigin,
          data: {
            type: "muse:space-action-call",
            spaceId: "space-origin",
            requestId: "req-bad",
            action: "evil_action",
            input: {},
          },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          source: widgetFrame.contentWindow,
          origin: badOrigin,
          data: {
            type: "muse:widget-resize",
            widgetId: "widget-origin-1",
            height: 640,
          },
        }),
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(saveCalls).toBe(0);
    expect(actionCalls).toBe(0);
    expect(widgetFrame.style.height).toBe("260px");
  });

  it("renders orphan widgets from tool-only Runs visibly in MainChatView even with no assistant message", async () => {
    const NOW = "2026-12-31T02:00:00.000Z";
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
    const ownerOnlyMessages: ChatMessageDto[] = [
      {
        id: 11,
        threadId: "main",
        role: "owner",
        content: "Run tool-only dashboard",
        status: "complete",
        runId: "run-tool-only",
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
    ];
    const orphanWidget: ChatWidgetDto = {
      id: "w-orphan-1",
      threadId: "main",
      runId: "run-tool-only",
      messageId: null,
      title: "Tool-Only Live Gauge",
      caption: "Rendered without an assistant bubble",
      html: "<div>Gauge 98%</div>",
      height: 220,
      kind: "html",
      createdAt: NOW,
    };

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/threads/main" && method === "GET") {
          return jsonResponse({
            thread,
            messages: ownerOnlyMessages,
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
            widgets: [orphanWidget],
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
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" ownerName="Owner" />
      </LocaleProvider>,
    );

    const card = await screen.findByTestId("chat-widget-card");
    expect(card.getAttribute("data-widget-id")).toBe("w-orphan-1");
    expect(screen.getByTestId("chat-widget-title").textContent).toBe(
      "Tool-Only Live Gauge",
    );

    const partitioned = partitionWidgetsForMessages(ownerOnlyMessages, [
      orphanWidget,
    ]);
    expect(partitioned.byMessage.size).toBe(0);
    expect(partitioned.orphanWidgets.map((w) => w.id)).toEqual(["w-orphan-1"]);
  });

  it("keeps both ChatWidgetCards busy simultaneously during concurrent deletions and localizes widget delete errors", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const NOW = "2026-12-31T03:00:00.000Z";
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
        id: 21,
        threadId: "main",
        role: "assistant",
        content: "Two widgets ready.",
        status: "complete",
        runId: "run-concurrent",
        inputTokens: 5,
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
    ];
    let currentWidgets: ChatWidgetDto[] = [
      {
        id: "w-conc-1",
        threadId: "main",
        runId: "run-concurrent",
        messageId: 21,
        title: "Widget One",
        caption: null,
        html: "<div>1</div>",
        height: 200,
        kind: "html",
        createdAt: NOW,
      },
      {
        id: "w-conc-2",
        threadId: "main",
        runId: "run-concurrent",
        messageId: 21,
        title: "Widget Two",
        caption: null,
        html: "<div>2</div>",
        height: 200,
        kind: "html",
        createdAt: NOW,
      },
    ];

    const deleteResolvers = new Map<string, (res: Response) => void>();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/threads/main" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              thread,
              messages,
              activeRun: null,
              latestRun: null,
              approvals: [],
              artifacts: [],
              widgets: currentWidgets,
            }),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return Promise.resolve(
            jsonResponse({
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
            }),
          );
        }
        const delMatch = url.match(/^\/api\/widgets\/([^/]+)$/);
        if (delMatch && method === "DELETE") {
          const widgetId = decodeURIComponent(delMatch[1]!);
          return new Promise<Response>((resolve) => {
            deleteResolvers.set(widgetId, resolve);
          });
        }
        return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" ownerName="Owner" />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getAllByTestId("chat-widget-card")).toHaveLength(2),
    );

    const getDeleteButton = (widgetId: string) => {
      const card = screen
        .getAllByTestId("chat-widget-card")
        .find((el) => el.getAttribute("data-widget-id") === widgetId)!;
      return card.querySelector(
        '[data-testid="chat-widget-delete"]',
      ) as HTMLButtonElement;
    };

    // Start deleting BOTH widgets concurrently.
    fireEvent.click(getDeleteButton("w-conc-1"));
    fireEvent.click(getDeleteButton("w-conc-2"));

    await waitFor(() => {
      expect(deleteResolvers.has("w-conc-1")).toBe(true);
      expect(deleteResolvers.has("w-conc-2")).toBe(true);
    });

    // BOTH delete buttons must be disabled simultaneously while both requests are in-flight.
    expect(getDeleteButton("w-conc-1").disabled).toBe(true);
    expect(getDeleteButton("w-conc-2").disabled).toBe(true);

    // Resolve first deletion; second card must remain busy!
    currentWidgets = currentWidgets.filter((item) => item.id !== "w-conc-1");
    deleteResolvers.get("w-conc-1")!(new Response(null, { status: 204 }));
    await waitFor(() =>
      expect(screen.getAllByTestId("chat-widget-card")).toHaveLength(1),
    );
    expect(getDeleteButton("w-conc-2").disabled).toBe(true);

    // Fail the second deletion with a generic English error and verify Chinese localization!
    deleteResolvers.get("w-conc-2")!(
      jsonResponse({ error: { message: "Something went wrong" } }, 500),
    );
    await waitFor(() => expect(getDeleteButton("w-conc-2").disabled).toBe(false));
    await waitFor(() =>
      expect(document.body.textContent).toContain("出现了一些问题"),
    );
  });
});
