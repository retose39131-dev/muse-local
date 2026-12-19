import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserStateDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { deriveBrowserTaskState } from "../src/lib/browser-activity";
import { BrowserTaskCard } from "../src/components/common/browser-task-card";
import { LiveBrowserPanel } from "../src/components/views/live-browser-panel";
import { BrowserSettingsPanel } from "../src/components/settings/settings-panels";

function wrapper({ children }: { children: React.ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function browserState(overrides: Partial<BrowserStateDto> = {}): BrowserStateDto {
  return {
    available: true,
    availability: "ready",
    activeRunId: "run-1",
    activeThreadId: "main",
    url: "https://nodeseek.com/t/1",
    title: "NodeSeek",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [
      {
        runId: "run-1",
        threadId: "main",
        url: "https://nodeseek.com/t/1",
        title: "NodeSeek",
      },
    ],
    vncPath: "/api/browser/vnc",
    ...overrides,
  };
}

const runWithBrowserStep = {
  id: "run-1",
  threadId: "main",
  title: "提交抽奖搜索",
  summary: null,
  status: "running" as const,
  triggerMessageId: null,
  routineId: null,
  error: null,
  inputTokens: 0,
  outputTokens: 0,
  createdAt: "2026-12-18T10:00:00.000Z",
  startedAt: "2026-12-18T10:00:00.000Z",
  completedAt: null,
  steps: [
    {
      id: 1,
      runId: "run-1",
      stepIndex: 0,
      kind: "tool" as const,
      status: "running" as const,
      toolName: "browser_navigate",
      iconKind: "browser" as const,
      detail: null,
      output: null,
      error: null,
      startedAt: "2026-12-18T10:00:00.000Z",
      completedAt: null,
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("browser task derivation", () => {
  it("exposes host, availability and run identity for an active browser task", () => {
    const state = deriveBrowserTaskState({
      browser: browserState(),
      run: runWithBrowserStep,
      threadId: "main",
    });
    expect(state.visible).toBe(true);
    expect(state.active).toBe(true);
    expect(state.unavailable).toBe(false);
    expect(state.availability).toBe("ready");
    expect(state.host).toBe("nodeseek.com");
    expect(state.actionTitle).toBe("提交抽奖搜索");
    expect(state.runId).toBe("run-1");
  });

  it("exposes an idle session for a completed Run so the card and panel stay visible", () => {
    const state = deriveBrowserTaskState({
      browser: browserState(),
      run: { ...runWithBrowserStep, status: "completed" },
      threadId: "main",
    });
    expect(state.visible).toBe(true);
    expect(state.active).toBe(false);
    expect(state.takeover).toBe(false);
    expect(state.actionTitle).toBe("提交抽奖搜索");
    expect(state.host).toBe("nodeseek.com");
  });

  it("shows an unavailable task when an active run has browser steps", () => {
    const state = deriveBrowserTaskState({
      browser: browserState({
        available: false,
        availability: "sandbox_not_configured",
        detail: "Sandbox URL is not configured.",
        activeRunId: null,
        activeThreadId: null,
        tabs: [],
        url: "",
        title: "",
      }),
      run: runWithBrowserStep,
      threadId: "main",
    });
    expect(state.visible).toBe(true);
    expect(state.unavailable).toBe(true);
    expect(state.availability).toBe("sandbox_not_configured");
    expect(state.detail).toBe("Sandbox URL is not configured.");
    expect(state.runId).toBe("run-1");
  });

  it("tolerates legacy browser payloads without availability or tabs", () => {
    const legacy = { available: false } as BrowserStateDto;
    const state = deriveBrowserTaskState({
      browser: legacy,
      run: runWithBrowserStep,
      threadId: "main",
    });
    expect(state.visible).toBe(true);
    expect(state.unavailable).toBe(true);
    expect(state.availability).toBe("browser_error");
  });

  it("waits instead of fabricating an unavailable reason while browser state is unknown", () => {
    const state = deriveBrowserTaskState({
      browser: null,
      run: runWithBrowserStep,
      threadId: "main",
    });
    expect(state.visible).toBe(false);
    expect(state.unavailable).toBe(false);
  });
});

describe("BrowserTaskCard", () => {
  it("renders the Muse-style task card and opens the browser", () => {
    const onOpen = vi.fn();
    const onThumbnailError = vi.fn();
    render(
      <LocaleProvider>
        <BrowserTaskCard
          title="浏览器"
          subtitle="正在工作 · nodeseek.com"
          openLabel="打开浏览器"
          thumbnailSrc="/api/browser/thumbnail?runId=run-1"
          onThumbnailError={onThumbnailError}
          onOpen={onOpen}
        />
      </LocaleProvider>,
    );
    const card = screen.getByTestId("browser-task-card");
    expect(card.textContent).toContain("浏览器");
    expect(card.textContent).toContain("正在工作 · nodeseek.com");
    const thumbnail = screen.getByTestId("browser-task-card-thumbnail-image");
    fireEvent.error(thumbnail);
    expect(onThumbnailError).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows the fallback icon when the thumbnail failed or the browser is unavailable", () => {
    render(
      <LocaleProvider>
        <BrowserTaskCard
          title="浏览器"
          subtitle="浏览器不可用"
          openLabel="打开浏览器"
          thumbnailSrc="/api/browser/thumbnail"
          thumbnailFailed
          unavailable
          availability="sandbox_unreachable"
          detail="connect ECONNREFUSED"
          onOpen={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("browser-task-card-thumbnail-image")).toBeNull();
    expect(
      screen.getByTestId("browser-task-card-thumbnail").getAttribute("data-state"),
    ).toBe("fallback");
    const availability = screen.getByTestId("browser-task-card-availability");
    expect(availability.getAttribute("data-availability")).toBe(
      "sandbox_unreachable",
    );
    expect(availability.textContent).toContain("沙箱未启动或无法连接");
    expect(availability.textContent).toContain("connect ECONNREFUSED");
  });
});

describe("LiveBrowserPanel unavailable state", () => {
  const noop = async () => true;

  function renderPanel(
    browser: BrowserStateDto | null,
    onRetry?: () => void,
  ) {
    return render(
      <LocaleProvider>
        <LiveBrowserPanel
          browser={browser}
          modal
          actionPending={false}
          error={null}
          onToggleModal={() => undefined}
          onClose={() => undefined}
          onTakeover={noop}
          onRelease={noop}
          onRetry={onRetry}
        />
      </LocaleProvider>,
    );
  }

  it.each([
    ["sandbox_not_configured", "沙箱浏览器未配置"],
    ["sandbox_unreachable", "沙箱未启动或无法连接"],
    ["browser_unsupported", "当前沙箱不支持浏览器"],
    ["browser_error", "浏览器当前不可用"],
  ] as const)("maps %s to a clear reason and skips mounting the VNC viewport", (availability, text) => {
    const onRetry = vi.fn();
    renderPanel(
      browserState({
        available: false,
        availability,
        detail: "technical detail",
        tabs: [],
      }),
      onRetry,
    );
    const unavailable = screen.getByTestId("browser-unavailable");
    expect(unavailable.getAttribute("data-availability")).toBe(availability);
    expect(screen.getByTestId("browser-unavailable-reason").textContent).toContain(text);
    expect(screen.getByTestId("browser-unavailable-detail").textContent).toContain(
      "technical detail",
    );
    expect(screen.getByTestId("browser-panel").getAttribute("data-vnc-status")).toBe(
      "unavailable",
    );
    expect(screen.queryByTestId("browser-vnc-viewport")).toBeNull();
    fireEvent.click(screen.getByTestId("browser-unavailable-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("BrowserSettingsPanel availability", () => {
  it("shows the unavailability reason and keeps the Live Browser event entry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/browser-permissions") {
          return jsonResponse({
            permissions: {
              visit: "allow",
              form: "ask",
              download: "allow",
              upload: "ask",
              credentials: "ask",
            },
          });
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({
            browser: browserState({
              available: false,
              availability: "sandbox_not_configured",
              detail: "Sandbox URL is not configured.",
              activeRunId: null,
              activeThreadId: null,
              tabs: [],
            }),
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const onOpenBrowser = vi.fn();
    window.addEventListener("muse-open-browser", onOpenBrowser);
    try {
      render(<BrowserSettingsPanel />, { wrapper });
      const availability = await screen.findByTestId(
        "settings-browser-availability",
      );
      expect(availability.getAttribute("data-availability")).toBe(
        "sandbox_not_configured",
      );
      expect(availability.textContent).toContain("沙箱浏览器未配置");
      fireEvent.click(screen.getByTestId("settings-open-browser"));
      expect(onOpenBrowser).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
    }
  });
});
