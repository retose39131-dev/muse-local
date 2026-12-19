import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { LocaleProvider } from "../../src/lib/i18n";
import { LibraryView } from "../../src/components/views/library-view";
import { MainChatView } from "../../src/components/views/main-chat-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.readyState = 3;
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Mobile 390x844 visual baseline", () => {
  it("wraps the Library header without horizontal overflow", async () => {
    await page.viewport(390, 844);
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/artifacts")) {
          return jsonResponse({ artifacts: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <div data-testid="mobile-library-shell" className="min-h-dvh w-full bg-bg-primary">
          <LibraryView filter="web" onSendPrompt={() => undefined} />
        </div>
      </LocaleProvider>,
    );
    await screen.findByTestId("library-empty");

    const shell = screen.getByTestId("mobile-library-shell");
    expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth + 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );

    const title = screen.getByRole("heading", { name: "空间" });
    const titleRect = title.getBoundingClientRect();
    expect(titleRect.width).toBeGreaterThan(60);
    expect(titleRect.right).toBeLessThanOrEqual(390);

    const create = screen.getByTestId("library-create-button");
    const createRect = create.getBoundingClientRect();
    expect(createRect.left).toBeGreaterThanOrEqual(0);
    expect(createRect.right).toBeLessThanOrEqual(390);
  });

  it("reserves space above the mobile bottom nav for the unfocused composer", async () => {
    await page.viewport(390, 844);
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse({
            thread: {
              id: "main",
              kind: "main",
              title: "主聊天",
              pinned: false,
              archived: false,
              createdAt: "2026-12-18T10:00:00.000Z",
              updatedAt: "2026-12-18T10:00:00.000Z",
            },
            messages: [],
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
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
        <div className="flex h-dvh min-h-0 flex-col overflow-hidden">
          <main className="min-h-0 flex-1 overflow-y-auto">
            <MainChatView threadId="main" />
          </main>
        </div>
      </LocaleProvider>,
    );
    const dock = await screen.findByTestId("composer-dock");
    await waitFor(() => expect(screen.getByTestId("composer-dock")).toBeTruthy());
    expect(getComputedStyle(dock).paddingBottom).toBe("76px");

    const composer = screen.getByTestId("chat-composer-form");
    const composerRect = composer.getBoundingClientRect();
    // The bottom nav capsule is 52px tall and sits 16px above the viewport.
    const navTop = 844 - 16 - 52;
    expect(composerRect.bottom).toBeLessThanOrEqual(navTop - 6);

    fireEvent.focus(screen.getByTestId("chat-composer"));
    await waitFor(() =>
      expect(getComputedStyle(dock).paddingBottom).toBe("12px"),
    );
    // Focusing another control inside the composer keeps the dock compact.
    screen.getByTestId("send-message").focus();
    await waitFor(() =>
      expect(getComputedStyle(dock).paddingBottom).toBe("12px"),
    );
  });
});
