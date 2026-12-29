import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedPostProvenanceDto, PasskeyDto } from "@muse/shared";
import { FeedWhyDialog } from "../src/components/common/feed-why-dialog";
import { NotificationSettingsPanel } from "../src/components/views/notification-settings-panel";
import { PasskeySettingsPanel } from "../src/components/views/passkey-settings-panel";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const { mockBrowserSupportsWebAuthn, mockStartRegistration } = vi.hoisted(
  () => ({
    mockBrowserSupportsWebAuthn: vi.fn(() => true),
    mockStartRegistration: vi.fn(),
  }),
);

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: mockBrowserSupportsWebAuthn,
  startRegistration: mockStartRegistration,
}));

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

function assertCleanSpinnerIcon(button: HTMLElement) {
  const icon = button.querySelector('svg[data-icon="inline-start"]');
  expect(icon).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).toContain("animate-spin");
  expect(className).not.toMatch(/(?<![\w-])(?:size-(?:\d|\[)|[hw]-(?:\d|\[))/);
}

const PASSKEY: PasskeyDto = {
  id: "pk-1",
  name: "MacBook",
  transports: ["internal"],
  deviceType: "multiDevice",
  backedUp: true,
  createdAt: "2026-12-29T00:00:00.000Z",
  lastUsedAt: null,
};

const FEED_PROVENANCE: FeedPostProvenanceDto = {
  postId: "post-1",
  explanation: "Summarized from your morning routine.",
  source: "daily-brief",
  category: "engineering",
  tags: ["architecture"],
  routineId: "rt-1",
  routineName: "Morning Digest",
  goalId: null,
  goalTitle: null,
  runId: "run-1",
  runTitle: "Digest Run",
  threadId: "main",
  threadTitle: "Main Chat",
};

describe("Ticket 02 v20 Passkey, Notification, and FeedWhyDialog browser hygiene", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    mockBrowserSupportsWebAuthn.mockReturnValue(true);
    mockStartRegistration.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("shows clean Spinner on passkey-rename-save and single-translated DOMException notices", async () => {
    const renameGate = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return Promise.resolve(jsonResponse({ passkeys: [PASSKEY] }));
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "PATCH") {
          return renameGate.promise;
        }
        if (
          url === "/api/auth/passkeys/register/options" &&
          method === "POST"
        ) {
          return Promise.resolve(jsonResponse({ flowId: "f-1", options: {} }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <PasskeySettingsPanel />
      </LocaleProvider>,
    );

    await screen.findByTestId("passkey-card");
    fireEvent.click(screen.getByTestId("passkey-rename"));
    const input = await screen.findByTestId("passkey-rename-input");
    fireEvent.change(input, { target: { value: "MacBook Pro" } });
    const saveBtn = screen.getByTestId("passkey-rename-save");
    fireEvent.click(saveBtn);

    await waitFor(() =>
      expect(saveBtn.getAttribute("aria-busy")).toBe("true"),
    );
    expect(saveBtn.hasAttribute("disabled")).toBe(true);
    assertCleanSpinnerIcon(saveBtn);

    renameGate.resolve(
      jsonResponse({ passkey: { ...PASSKEY, name: "MacBook Pro" } }),
    );
    const notice = await screen.findByTestId("passkey-notice");
    expect(notice.textContent).toBe("通行密钥已重命名。");

    mockStartRegistration.mockRejectedValueOnce(
      new DOMException("cancelled", "NotAllowedError"),
    );
    fireEvent.click(screen.getByTestId("passkey-register-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("passkey-notice").textContent).toBe(
        "通行密钥创建已取消或超时。",
      ),
    );

    cleanup();
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    mockStartRegistration.mockRejectedValueOnce(
      new DOMException("cancelled", "NotAllowedError"),
    );
    render(
      <LocaleProvider>
        <PasskeySettingsPanel />
      </LocaleProvider>,
    );
    await screen.findByTestId("passkey-card");
    fireEvent.click(screen.getByTestId("passkey-register-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("passkey-notice").textContent).toBe(
        "Passkey creation was cancelled or timed out.",
      ),
    );
  });

  it("renders Skeleton loading state and single-translated notices in NotificationSettingsPanel", async () => {
    const initialSettings = deferred<Response>();
    let settings = {
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
      updatedAt: "2026-12-29T00:00:00.000Z",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/notifications/settings" && method === "GET") {
          return initialSettings.promise;
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          const patch = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          settings = { ...settings, ...patch };
          return Promise.resolve(
            jsonResponse({ settings, vapidPublicKey: "BKey" }),
          );
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(jsonResponse({ logs: [] }));
        }
        if (url === "/api/heartbeat/settings") {
          return Promise.resolve(
            jsonResponse({
              enabled: true,
              intervalMinutes: 30,
              nextCheckAt: null,
              lastCheckedAt: null,
              updatedAt: "2026-12-29T00:00:00.000Z",
            }),
          );
        }
        if (url === "/api/settings/owner") {
          return Promise.resolve(
            jsonResponse({
              timezone: "Asia/Shanghai",
              updatedAt: "2026-12-29T00:00:00.000Z",
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );

    const loadingRegion = await screen.findByTestId("notifications-loading");
    expect(loadingRegion.getAttribute("aria-busy")).toBe("true");
    expect(loadingRegion.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThan(0);
    expect(loadingRegion.textContent?.trim()).toBe("");

    initialSettings.resolve(jsonResponse({ settings, vapidPublicKey: "BKey" }));
    await screen.findByTestId("notifications-panel");
    fireEvent.click(screen.getByTestId("notification-toggle-webPushEnabled"));
    await waitFor(() =>
      expect(screen.getByTestId("notifications-notice").textContent).toBe(
        "已停用 网页推送。",
      ),
    );

    cleanup();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/settings") {
          return Promise.resolve(
            jsonResponse(
              { error: { message: "Unable to load notification settings." } },
              500,
            ),
          );
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(jsonResponse({ logs: [] }));
        }
        if (url === "/api/heartbeat/settings") {
          return Promise.resolve(
            jsonResponse({
              enabled: true,
              intervalMinutes: 30,
              nextCheckAt: null,
              lastCheckedAt: null,
              updatedAt: "2026-12-29T00:00:00.000Z",
            }),
          );
        }
        if (url === "/api/settings/owner") {
          return Promise.resolve(
            jsonResponse({
              timezone: "Asia/Shanghai",
              updatedAt: "2026-12-29T00:00:00.000Z",
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <NotificationSettingsPanel />
      </LocaleProvider>,
    );
    const errorNotice = await screen.findByTestId("notifications-notice");
    expect(errorNotice.textContent).toBe("无法加载通知设置。");
  });

  it("renders Skeleton loading state and size=sm close button without h-9 in FeedWhyDialog", async () => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    const onClose = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <FeedWhyDialog
          open
          loading
          provenance={null}
          error={null}
          postTitle="Digest"
          onClose={onClose}
        />
      </LocaleProvider>,
    );

    const dialog = await screen.findByTestId("feed-why-dialog");
    const loadingRegion = within(dialog).getByTestId("feed-why-loading");
    expect(loadingRegion.getAttribute("aria-busy")).toBe("true");
    expect(loadingRegion.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThan(0);
    expect(dialog.textContent).not.toContain("Loading…");

    rerender(
      <LocaleProvider>
        <FeedWhyDialog
          open
          loading={false}
          provenance={FEED_PROVENANCE}
          error={null}
          postTitle="Digest"
          onClose={onClose}
        />
      </LocaleProvider>,
    );

    expect(
      await within(dialog).findByTestId("feed-why-explanation"),
    ).toBeTruthy();
    const closeButtons = within(dialog).getAllByRole("button", {
      name: "Close",
    });
    const footerClose = closeButtons.find(
      (btn) => btn.getAttribute("data-testid") !== "feed-why-close",
    );
    expect(footerClose).toBeTruthy();
    expect(footerClose?.className).toContain("h-8");
    expect(footerClose?.className).not.toContain("h-9");
    fireEvent.click(footerClose!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
