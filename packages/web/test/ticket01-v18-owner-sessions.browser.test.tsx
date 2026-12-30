import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerSessionDto } from "@muse/shared";
import { DevicesPanel } from "../src/components/settings/devices-wallet-panels";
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

function makeSession(
  id: string,
  overrides: Partial<OwnerSessionDto> = {},
): OwnerSessionDto {
  return {
    id,
    createdAt: "2026-12-28T10:00:00.000Z",
    lastSeenAt: "2026-12-28T11:00:00.000Z",
    expiresAt: "2027-01-28T10:00:00.000Z",
    current: false,
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
    ...overrides,
  };
}

function assertCleanInlineIcon(
  button: HTMLElement,
  { spinning }: { spinning: boolean },
) {
  const icon = button.querySelector('svg[data-icon="inline-start"]');
  expect(icon).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).not.toMatch(/(?<![\w-])(?:size-(?:\d|\[)|[hw]-(?:\d|\[))/);
  if (spinning) {
    expect(className).toContain("animate-spin");
  } else {
    expect(className).not.toContain("animate-spin");
  }
}

describe("Ticket 01 v18 DevicesPanel shadcn/ui and bulk revoke", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders Skeleton loading state while fetching sessions without bulk button", async () => {
    const pendingLoad = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => pendingLoad.promise),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    const loading = screen.getByTestId("sessions-loading");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
    expect(screen.queryByText("Loading sessions…")).toBeNull();

    pendingLoad.resolve(jsonResponse({ sessions: [] }));
    await waitFor(() => expect(screen.getByTestId("sessions-empty")).toBeTruthy());
  });

  it("renders EmptyState when there are no active sessions and hides bulk button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(jsonResponse({ sessions: [] }))),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    const empty = await waitFor(() => screen.getByTestId("sessions-empty"));
    expect(empty.textContent).toContain("No active sessions.");
    expect(empty.textContent).toContain(
      "Sign in from a browser or device to manage active sessions here.",
    );
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
  });

  it("hides bulk sign-out when only the current session exists", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            sessions: [makeSession("s-cur", { current: true })],
          }),
        ),
      ),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
    expect(screen.getAllByTestId("session-row")[0]?.getAttribute("data-current")).toBe(
      "true",
    );
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
  });

  it("bulk-revokes other sessions with aria-busy Spinner, clean icon sizing, and cross-disabled controls", async () => {
    const pendingBulk = deferred<Response>();
    let bulkCalls = 0;
    const sessions = [
      makeSession("s-cur", {
        current: true,
        userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
      }),
      makeSession("s-other-1", {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
      }),
      makeSession("s-other-2", {
        userAgent: "Mozilla/5.0 (Windows NT 10.0) Edg/131.0",
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(jsonResponse({ sessions }));
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          bulkCalls += 1;
          return pendingBulk.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(3));
    const bulkBtn = screen.getByTestId("sessions-revoke-others");
    expect(bulkBtn.getAttribute("aria-busy")).toBe("false");
    expect(bulkBtn.textContent).toContain("Sign out other devices");
    assertCleanInlineIcon(bulkBtn, { spinning: false });

    fireEvent.click(bulkBtn);
    fireEvent.click(bulkBtn);
    await waitFor(() => expect(bulkBtn.getAttribute("aria-busy")).toBe("true"));
    expect(bulkCalls).toBe(1);
    expect(bulkBtn.textContent).toContain("Signing out other devices…");
    expect(bulkBtn.hasAttribute("disabled")).toBe(true);
    assertCleanInlineIcon(bulkBtn, { spinning: true });
    for (const row of screen.getAllByTestId("session-row")) {
      expect(within(row).getByRole("button").hasAttribute("disabled")).toBe(true);
    }

    pendingBulk.resolve(jsonResponse({ revoked: 2 }));
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
    expect(screen.getAllByTestId("session-row")[0]?.getAttribute("data-current")).toBe(
      "true",
    );
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
    expect(screen.getByTestId("sessions-notice").textContent).toContain(
      "Signed out 2 other devices.",
    );
  });

  it("shows aria-busy Spinner during single session revoke in the device detail subview and returns to root", async () => {
    const pendingSingle = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              sessions: [
                makeSession("s-cur", { current: true }),
                makeSession("s-other"),
              ],
            }),
          );
        }
        if (url === "/api/auth/sessions/s-other" && method === "DELETE") {
          return pendingSingle.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId("session-row")[1]!);
    const revokeBtn = await screen.findByTestId("session-revoke");
    fireEvent.click(revokeBtn);

    await waitFor(() => expect(revokeBtn.getAttribute("aria-busy")).toBe("true"));
    expect(revokeBtn.hasAttribute("disabled")).toBe(true);
    assertCleanInlineIcon(revokeBtn, { spinning: true });
    pendingSingle.resolve(new Response(null, { status: 204 }));
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
  });

  it("renders Simplified Chinese copy for bulk sign-out and empty state", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const pendingBulk = deferred<Response>();
    let returnEmpty = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              sessions: returnEmpty
                ? []
                : [
                    makeSession("s-cur", { current: true }),
                    makeSession("s-1"),
                    makeSession("s-2"),
                  ],
            }),
          );
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return pendingBulk.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    const bulkBtn = await waitFor(() => screen.getByTestId("sessions-revoke-others"));
    expect(bulkBtn.textContent).toContain("退出其他设备");
    fireEvent.click(bulkBtn);
    await waitFor(() =>
      expect(bulkBtn.textContent).toContain("正在退出其他设备…"),
    );
    pendingBulk.resolve(jsonResponse({ revoked: 2 }));
    await waitFor(() =>
      expect(screen.getByTestId("sessions-notice").textContent).toContain(
        "已退出 2 台其他设备。",
      ),
    );
    cleanup();

    returnEmpty = true;
    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );
    const empty = await waitFor(() => screen.getByTestId("sessions-empty"));
    expect(empty.textContent).toContain("暂无活跃会话。");
    expect(empty.textContent).toContain(
      "从浏览器或设备登录后，即可在此管理活跃会话。",
    );
  });
});
