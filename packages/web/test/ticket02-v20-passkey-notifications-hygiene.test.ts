import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  NotificationLogDto,
  NotificationSettingsDto,
} from "@muse/shared";
import { useNotifications } from "../src/hooks/use-notifications";
import { usePasskeys } from "../src/hooks/use-passkeys";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const {
  mockBrowserSupportsWebAuthn,
  mockStartRegistration,
  mockBrowserPushSupported,
  mockGetCurrentPushEndpoint,
  mockSubscribeBrowserPush,
  mockUnsubscribeBrowserPush,
} = vi.hoisted(() => ({
  mockBrowserSupportsWebAuthn: vi.fn(() => true),
  mockStartRegistration: vi.fn(),
  mockBrowserPushSupported: vi.fn(() => true),
  mockGetCurrentPushEndpoint: vi.fn<() => Promise<string | null>>(
    async () => null,
  ),
  mockSubscribeBrowserPush: vi.fn(),
  mockUnsubscribeBrowserPush: vi.fn(async () => null),
}));

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: mockBrowserSupportsWebAuthn,
  startRegistration: mockStartRegistration,
}));

vi.mock("../src/lib/web-push-client", () => ({
  browserPushSupported: mockBrowserPushSupported,
  getCurrentPushEndpoint: mockGetCurrentPushEndpoint,
  subscribeBrowserPush: mockSubscribeBrowserPush,
  unsubscribeBrowserPush: mockUnsubscribeBrowserPush,
}));

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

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

function makeSettings(
  overrides: Partial<NotificationSettingsDto> = {},
): NotificationSettingsDto {
  return {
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
    ...overrides,
  };
}

function makeLog(
  id: number,
  overrides: Partial<NotificationLogDto> = {},
): NotificationLogDto {
  return {
    id,
    channel: "web_push",
    event: "approval_created",
    target: "browser",
    status: "sent",
    statusCode: 200,
    error: null,
    deepLink: null,
    threadId: null,
    runId: null,
    approvalId: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 02 v20 usePasskeys single-translation error localization", () => {
  let secureContextDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    secureContextDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "isSecureContext",
    );
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    mockBrowserSupportsWebAuthn.mockReturnValue(true);
    mockStartRegistration.mockReset();
  });

  afterEach(() => {
    if (secureContextDescriptor) {
      Object.defineProperty(window, "isSecureContext", secureContextDescriptor);
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  const domErrorCases: Array<{
    name: string;
    zh: string;
    en: string;
  }> = [
    {
      name: "SecurityError",
      zh: "通行密钥需要 localhost 等域名或 HTTPS 主机名；浏览器会拒绝 IP 地址来源。",
      en: "Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins.",
    },
    {
      name: "NotAllowedError",
      zh: "通行密钥创建已取消或超时。",
      en: "Passkey creation was cancelled or timed out.",
    },
    {
      name: "AbortError",
      zh: "通行密钥创建已取消或超时。",
      en: "Passkey creation was cancelled or timed out.",
    },
    {
      name: "InvalidStateError",
      zh: "该认证器已为 Muse 本地注册过通行密钥。",
      en: "This authenticator already has a Passkey registered for Muse Local.",
    },
  ];

  for (const locale of ["zh-CN", "en"] as const) {
    it(`localizes DOMException errors once in ${locale}`, async () => {
      window.localStorage.setItem("muse.locale", locale);
      setCurrentLocale(locale);
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
          const url = String(input);
          const method = init.method ?? "GET";
          if (url === "/api/auth/passkeys" && method === "GET") {
            return Promise.resolve(jsonResponse({ passkeys: [] }));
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

      const { result } = renderHook(() => usePasskeys(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      for (const testCase of domErrorCases) {
        mockStartRegistration.mockRejectedValueOnce(
          new DOMException("native message", testCase.name),
        );
        await act(async () => {
          await result.current.handleRegister();
        });
        expect(result.current.notice).toEqual({
          kind: "error",
          text: locale === "zh-CN" ? testCase.zh : testCase.en,
        });
      }

      // @simplewebauthn/browser throws WebAuthnError extends Error (not DOMException)
      for (const testCase of domErrorCases) {
        const webAuthnErr = new Error("The authenticator was previously registered");
        webAuthnErr.name = testCase.name;
        mockStartRegistration.mockRejectedValueOnce(webAuthnErr);
        await act(async () => {
          await result.current.handleRegister();
        });
        expect(result.current.notice).toEqual({
          kind: "error",
          text: locale === "zh-CN" ? testCase.zh : testCase.en,
        });
      }

      // Wrapped WebAuthnError whose cause carries the browser DOMException name
      const wrapped = new Error("wrapped webauthn failure", {
        cause: new DOMException("user cancelled", "NotAllowedError"),
      });
      wrapped.name = "WebAuthnError";
      mockStartRegistration.mockRejectedValueOnce(wrapped);
      await act(async () => {
        await result.current.handleRegister();
      });
      expect(result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "通行密钥创建已取消或超时。"
            : "Passkey creation was cancelled or timed out.",
      });
    });

    it(`localizes unsupported browser and opaque fallback errors once in ${locale}`, async () => {
      window.localStorage.setItem("muse.locale", locale);
      setCurrentLocale(locale);
      mockBrowserSupportsWebAuthn.mockReturnValue(false);
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(jsonResponse({ passkeys: [] }))),
      );

      const unsupportedHook = renderHook(() => usePasskeys(), { wrapper });
      await waitFor(() => expect(unsupportedHook.result.current.loading).toBe(false));
      await act(async () => {
        await unsupportedHook.result.current.handleRegister();
      });
      expect(unsupportedHook.result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "通行密钥需要 HTTPS（或 localhost）以及支持 WebAuthn 的浏览器。"
            : "Passkeys require HTTPS (or localhost) and a WebAuthn-capable browser.",
      });
      expect(unsupportedHook.result.current.registering).toBe(false);

      mockBrowserSupportsWebAuthn.mockReturnValue(true);
      mockStartRegistration.mockRejectedValueOnce("opaque");
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
          const url = String(input);
          const method = init.method ?? "GET";
          if (url === "/api/auth/passkeys" && method === "GET") {
            return Promise.resolve(jsonResponse({ passkeys: [] }));
          }
          if (
            url === "/api/auth/passkeys/register/options" &&
            method === "POST"
          ) {
            return Promise.resolve(jsonResponse({ flowId: "f-2", options: {} }));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const fallbackHook = renderHook(() => usePasskeys(), { wrapper });
      await waitFor(() => expect(fallbackHook.result.current.loading).toBe(false));
      await act(async () => {
        await fallbackHook.result.current.handleRegister();
      });
      expect(fallbackHook.result.current.notice).toEqual({
        kind: "error",
        text: locale === "zh-CN" ? "出现了一些问题" : "Something went wrong",
      });
    });
  }
});

describe("Ticket 02 v20 useNotifications concurrency, StrictMode, and single translation", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
    setCurrentLocale("en");
    mockBrowserPushSupported.mockReturnValue(true);
    mockGetCurrentPushEndpoint.mockReset().mockResolvedValue(null);
    mockSubscribeBrowserPush.mockReset();
    mockUnsubscribeBrowserPush.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("prevents slow initial load() from clobbering saved anti-noise settings while still committing logs", async () => {
    const slowSettings = deferred<Response>();
    const initialLogs = [makeLog(1, { target: "initial-log" })];
    const savedSettings = makeSettings({
      quietHoursEnabled: true,
      quietStart: "22:30",
      quietEnd: "07:30",
      dedupWindowMinutes: 15,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/notifications/settings" && method === "GET") {
          return slowSettings.promise;
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({ settings: savedSettings, vapidPublicKey: "BKey" }),
          );
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(jsonResponse({ logs: initialLogs }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useNotifications(), { wrapper });
    expect(result.current.loading).toBe(true);

    act(() => {
      result.current.setAntiNoiseDraft({
        quietHoursEnabled: true,
        quietStart: "22:30",
        quietEnd: "07:30",
        dedupWindowMinutes: "15",
      });
    });

    await act(async () => {
      await result.current.handleSaveAntiNoise();
    });
    expect(result.current.settings?.settings).toEqual(savedSettings);
    expect(result.current.antiNoiseDraft).toEqual({
      quietHoursEnabled: true,
      quietStart: "22:30",
      quietEnd: "07:30",
      dedupWindowMinutes: "15",
    });

    await act(async () => {
      slowSettings.resolve(
        jsonResponse({
          settings: makeSettings({
            quietHoursEnabled: false,
            quietStart: "23:00",
            quietEnd: "08:00",
            dedupWindowMinutes: 5,
          }),
          vapidPublicKey: "BKey",
        }),
      );
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.settings?.settings).toEqual(savedSettings);
    expect(result.current.antiNoiseDraft).toEqual({
      quietHoursEnabled: true,
      quietStart: "22:30",
      quietEnd: "07:30",
      dedupWindowMinutes: "15",
    });
    expect(result.current.logs).toEqual(initialLogs);
  });

  it("prevents slow initial load() resolve and reject from overwriting updateSettings()", async () => {
    const slowResolve = deferred<Response>();
    const updated = makeSettings({ webPushEnabled: false });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/notifications/settings" && method === "GET") {
          return slowResolve.promise;
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({ settings: updated, vapidPublicKey: "BKey" }),
          );
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(jsonResponse({ logs: [] }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const resolveHook = renderHook(() => useNotifications(), { wrapper });
    await act(async () => {
      await resolveHook.result.current.updateSettings(
        { webPushEnabled: false },
        "已停用 网页推送。",
      );
    });
    await act(async () => {
      slowResolve.resolve(
        jsonResponse({
          settings: makeSettings({ webPushEnabled: true }),
          vapidPublicKey: "BKey",
        }),
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(resolveHook.result.current.loading).toBe(false));
    expect(resolveHook.result.current.settings?.settings.webPushEnabled).toBe(
      false,
    );
    expect(resolveHook.result.current.notice).toEqual({
      kind: "ok",
      text: "已停用 网页推送。",
    });
    resolveHook.unmount();

    const slowReject = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/notifications/settings" && method === "GET") {
          return slowReject.promise;
        }
        if (url === "/api/notifications/settings" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({ settings: updated, vapidPublicKey: "BKey" }),
          );
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(jsonResponse({ logs: [] }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const rejectHook = renderHook(() => useNotifications(), { wrapper });
    await act(async () => {
      await rejectHook.result.current.updateSettings(
        { webPushEnabled: false },
        "Web Push disabled.",
      );
    });
    await act(async () => {
      slowReject.reject(new Error("Late initial load failure"));
      await Promise.resolve();
    });
    await waitFor(() => expect(rejectHook.result.current.loading).toBe(false));
    expect(rejectHook.result.current.settings?.settings.webPushEnabled).toBe(
      false,
    );
    expect(rejectHook.result.current.notice).toEqual({
      kind: "ok",
      text: "Web Push disabled.",
    });
  });

  it("drops out-of-order refreshLogs() and stale initial load() logs without dropping settings", async () => {
    const initialSettings = deferred<Response>();
    const initialLogs = deferred<Response>();
    const refreshOne = deferred<Response>();
    const refreshTwo = deferred<Response>();
    let logCall = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/settings") {
          return initialSettings.promise;
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          logCall += 1;
          if (logCall === 1) return initialLogs.promise;
          if (logCall === 2) return refreshOne.promise;
          return refreshTwo.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useNotifications(), { wrapper });
    expect(logCall).toBe(1);

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.refreshLogs();
      p2 = result.current.refreshLogs();
    });
    expect(logCall).toBe(3);

    const newest = [makeLog(3, { target: "newest" })];
    await act(async () => {
      refreshTwo.resolve(jsonResponse({ logs: newest }));
      await p2;
    });
    expect(result.current.logs).toEqual(newest);

    await act(async () => {
      refreshOne.resolve(
        jsonResponse({ logs: [makeLog(2, { target: "older" })] }),
      );
      await p1;
    });
    expect(result.current.logs).toEqual(newest);

    const freshSettings = makeSettings({ quietStart: "21:00" });
    await act(async () => {
      initialLogs.resolve(
        jsonResponse({ logs: [makeLog(1, { target: "initial-stale" })] }),
      );
      initialSettings.resolve(
        jsonResponse({ settings: freshSettings, vapidPublicKey: "BKey" }),
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.logs).toEqual(newest);
    expect(result.current.settings?.settings.quietStart).toBe("21:00");
  });

  it("handles StrictMode remounts and unmount cleanup safely", async () => {
    const firstSettings = deferred<Response>();
    const secondSettings = deferred<Response>();
    const firstEndpoint = deferred<string | null>();
    const secondEndpoint = deferred<string | null>();
    let settingsCall = 0;
    let endpointCall = 0;

    mockGetCurrentPushEndpoint.mockImplementation(() => {
      endpointCall += 1;
      return endpointCall === 1 ? firstEndpoint.promise : secondEndpoint.promise;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/notifications/settings") {
          settingsCall += 1;
          return settingsCall === 1
            ? firstSettings.promise
            : secondSettings.promise;
        }
        if (url === "/api/notifications/webhooks") {
          return Promise.resolve(jsonResponse({ webhooks: [] }));
        }
        if (url.startsWith("/api/notifications/logs")) {
          return Promise.resolve(
            jsonResponse({
              logs: [makeLog(settingsCall, { target: `m-${settingsCall}` })],
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result, unmount } = renderHook(() => useNotifications(), {
      wrapper,
      reactStrictMode: true,
    });
    expect(settingsCall).toBe(2);
    expect(result.current.loading).toBe(true);

    await act(async () => {
      firstSettings.resolve(
        jsonResponse({
          settings: makeSettings({ quietStart: "01:00" }),
          vapidPublicKey: "stale",
        }),
      );
      firstEndpoint.resolve("https://push.example/stale");
      await Promise.resolve();
    });
    expect(result.current.settings).toBeNull();
    expect(result.current.currentEndpoint).toBeNull();
    expect(result.current.loading).toBe(true);

    await act(async () => {
      secondSettings.resolve(
        jsonResponse({
          settings: makeSettings({ quietStart: "22:00" }),
          vapidPublicKey: "fresh",
        }),
      );
      secondEndpoint.resolve("https://push.example/fresh");
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.settings?.settings.quietStart).toBe("22:00");
    expect(result.current.currentEndpoint).toBe("https://push.example/fresh");

    const lateRefresh = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => lateRefresh.promise),
    );
    let pendingRefresh!: Promise<void>;
    act(() => {
      pendingRefresh = result.current.refreshLogs();
    });
    unmount();
    await act(async () => {
      lateRefresh.resolve(jsonResponse({ logs: [makeLog(99)] }));
      await pendingRefresh;
    });
  });

  it("returns single-translated notices for validation, save, test push fallback, and load error", async () => {
    for (const locale of ["zh-CN", "en"] as const) {
      window.localStorage.setItem("muse.locale", locale);
      setCurrentLocale(locale);
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
          const url = String(input);
          const method = init.method ?? "GET";
          if (url === "/api/notifications/settings" && method === "GET") {
            return Promise.resolve(
              jsonResponse({ settings: makeSettings(), vapidPublicKey: "BKey" }),
            );
          }
          if (url === "/api/notifications/settings" && method === "PUT") {
            return Promise.resolve(
              jsonResponse({
                settings: makeSettings({ quietHoursEnabled: true }),
                vapidPublicKey: "BKey",
              }),
            );
          }
          if (url === "/api/notifications/test-push" && method === "POST") {
            return Promise.resolve(
              jsonResponse({
                sent: 0,
                failed: 1,
                deliveries: [{ ok: false, error: null }],
              }),
            );
          }
          if (url === "/api/notifications/webhooks") {
            return Promise.resolve(jsonResponse({ webhooks: [] }));
          }
          if (url.startsWith("/api/notifications/logs")) {
            return Promise.resolve(jsonResponse({ logs: [] }));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result, unmount } = renderHook(() => useNotifications(), {
        wrapper,
      });
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => {
        result.current.setAntiNoiseDraft({
          quietHoursEnabled: true,
          quietStart: "bad",
          quietEnd: "08:00",
          dedupWindowMinutes: "5",
        });
      });
      await act(async () => {
        await result.current.handleSaveAntiNoise();
      });
      expect(result.current.antiNoiseNotice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "静默时间必须使用 00:00 至 23:59 之间的 HH:MM 格式。"
            : "Quiet hours must use HH:MM between 00:00 and 23:59.",
      });

      act(() => {
        result.current.setAntiNoiseDraft({
          quietHoursEnabled: true,
          quietStart: "23:00",
          quietEnd: "08:00",
          dedupWindowMinutes: "5",
        });
      });
      await act(async () => {
        await result.current.handleSaveAntiNoise();
      });
      expect(result.current.antiNoiseNotice).toEqual({
        kind: "ok",
        text:
          locale === "zh-CN"
            ? "防打扰设置已保存。"
            : "Anti-noise settings saved.",
      });

      await act(async () => {
        await result.current.sendTestPush();
      });
      expect(result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "测试推送失败（已发送 0，失败 1）：推送端点拒绝了请求"
            : "Test push failed (0 sent, 1 failed): Push endpoint rejected the request",
      });
      unmount();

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
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const errorHook = renderHook(() => useNotifications(), { wrapper });
      await waitFor(() => expect(errorHook.result.current.loading).toBe(false));
      expect(errorHook.result.current.notice).toEqual({
        kind: "error",
        text:
          locale === "zh-CN"
            ? "无法加载通知设置。"
            : "Unable to load notification settings.",
      });
      errorHook.unmount();
    }
  });

  it("rejects empty or whitespace-only dedupWindowMinutes instead of coercing to 0", async () => {
    const { validateAntiNoiseDraft } = await import(
      "../src/lib/notification-settings-draft"
    );
    const idT = ((key: string) => key) as unknown as import("../src/lib/i18n").Translate;
    for (const bad of ["", "   ", "-1", "1.5", "1441", "abc"]) {
      const result = validateAntiNoiseDraft(
        {
          quietHoursEnabled: true,
          quietStart: "22:00",
          quietEnd: "07:00",
          dedupWindowMinutes: bad,
        },
        idT,
      );
      expect(result.ok, `expected "${bad}" to fail validation`).toBe(false);
    }
    const zeroResult = validateAntiNoiseDraft(
      {
        quietHoursEnabled: false,
        quietStart: "23:00",
        quietEnd: "08:00",
        dedupWindowMinutes: "0",
      },
      idT,
    );
    expect(zeroResult).toEqual({
      ok: true,
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 0,
    });
  });
});
