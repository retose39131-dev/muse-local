import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserPermissionMatrix } from "@muse/shared";
import { BrowserSettingsPanel } from "../src/components/settings/browser-settings-panel";
import { HelpPanel } from "../src/components/settings/help-legal-panels";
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

const INITIAL_PERMS: BrowserPermissionMatrix = {
  visit: "allow",
  form: "ask",
  download: "allow",
  upload: "ask",
  credentials: "ask",
};

describe("Ticket 02 v18 BrowserSettingsPanel concurrent updates and cookie clearing spinner", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("merges concurrent browser permission changes and rolls back only a failing select", async () => {
    const visitPut = deferred<Response>();
    const downloadPut = deferred<Response>();
    const formPut = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, string>;
          if ("visit" in body) return visitPut.promise;
          if ("download" in body) return downloadPut.promise;
          if ("form" in body) return formPut.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <BrowserSettingsPanel />
      </LocaleProvider>,
    );

    const visitSelect = screen.getByTestId("browser-permission-visit") as HTMLSelectElement;
    const downloadSelect = screen.getByTestId("browser-permission-download") as HTMLSelectElement;
    const formSelect = screen.getByTestId("browser-permission-form") as HTMLSelectElement;

    await waitFor(() => expect(visitSelect.disabled).toBe(false));

    fireEvent.change(visitSelect, { target: { value: "deny" } });
    fireEvent.change(downloadSelect, { target: { value: "ask" } });
    fireEvent.change(formSelect, { target: { value: "allow" } });

    downloadPut.resolve(
      jsonResponse({
        permissions: { ...INITIAL_PERMS, visit: "allow", download: "ask" },
      }),
    );
    visitPut.resolve(
      jsonResponse({
        permissions: { ...INITIAL_PERMS, visit: "deny", download: "allow" },
      }),
    );
    formPut.resolve(
      jsonResponse(
        { error: { code: "INTERNAL", message: "Form policy write failed" } },
        500,
      ),
    );

    await waitFor(() => {
      const notice = screen.getByTestId("browser-settings-notice");
      expect(notice.getAttribute("role")).toBe("alert");
      expect(notice.textContent).toContain("Form policy write failed");
    });
    expect(visitSelect.value).toBe("deny");
    expect(downloadSelect.value).toBe("ask");
    expect(formSelect.value).toBe("ask");
  });

  it("shows aria-busy and clean inline Spinner on browser-clear-cookies while clearing (en and zh-CN)", async () => {
    const firstClear = deferred<Response>();
    const secondClear = deferred<Response>();
    let clearAttempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(jsonResponse({ permissions: INITIAL_PERMS }));
        }
        if (url === "/api/browser/state") {
          return Promise.resolve(jsonResponse({ browser: null }));
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          clearAttempt += 1;
          return clearAttempt === 1 ? firstClear.promise : secondClear.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <BrowserSettingsPanel />
      </LocaleProvider>,
    );

    const clearBtn = screen.getByTestId("browser-clear-cookies");
    expect(clearBtn.getAttribute("aria-busy")).toBe("false");
    expect(clearBtn.querySelector('svg[data-icon="inline-start"]')).toBeNull();

    fireEvent.click(clearBtn);
    const confirmBar = await screen.findByTestId("browser-clear-cookies-confirm");
    fireEvent.click(within(confirmBar).getByRole("button", { name: "Clear cookies" }));

    await waitFor(() => expect(clearBtn.getAttribute("aria-busy")).toBe("true"));
    expect(clearBtn.hasAttribute("disabled")).toBe(true);
    expect(clearBtn.textContent).toContain("Clearing…");
    assertCleanInlineIcon(clearBtn, { spinning: true });

    firstClear.resolve(jsonResponse({ cleared: true }));
    await waitFor(() => expect(clearBtn.getAttribute("aria-busy")).toBe("false"));
    expect(clearBtn.querySelector('svg[data-icon="inline-start"]')).toBeNull();
    expect(screen.queryByTestId("browser-clear-cookies-confirm")).toBeNull();
    expect(screen.getByTestId("browser-settings-notice").getAttribute("role")).toBe("status");
    cleanup();

    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <BrowserSettingsPanel />
      </LocaleProvider>,
    );
    const zhClearBtn = screen.getByTestId("browser-clear-cookies");
    fireEvent.click(zhClearBtn);
    const zhConfirmBar = await screen.findByTestId("browser-clear-cookies-confirm");
    fireEvent.click(within(zhConfirmBar).getByRole("button", { name: "清除 Cookie" }));
    await waitFor(() => expect(zhClearBtn.getAttribute("aria-busy")).toBe("true"));
    expect(zhClearBtn.textContent).toContain("正在清除…");
    assertCleanInlineIcon(zhClearBtn, { spinning: true });
    secondClear.resolve(jsonResponse({ cleared: true }));
    await waitFor(() => expect(zhClearBtn.getAttribute("aria-busy")).toBe("false"));
  });
});

describe("Ticket 02 v18 HelpPanel diagnostics AlertBanner tone and concurrency", () => {
  let originalClipboard: PropertyDescriptor | undefined;

  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  });

  afterEach(() => {
    cleanup();
    if (originalClipboard) {
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    } else {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders help-notice with tone='error' (role='alert') on clipboard failure, deduplicates clicks, and switches to tone='ok' on success", async () => {
    const pendingFail = deferred<void>();
    let calls = 0;
    const writeText = vi.fn(() => {
      calls += 1;
      return calls === 1 ? pendingFail.promise : Promise.resolve(undefined);
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            service: "muse-control",
            version: "1.8.0",
            owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
            vault: { unlocked: true, algorithm: "aes-256-gcm" },
            sandbox: { status: "online", version: "0.9", latencyMs: 5 },
            assistant: {
              status: "connected",
              profile: {
                name: "Muse",
                locale: "en",
                avatar: { kind: "preset", preset: "phoenix", url: null },
                updatedAt: "2026-01-01T00:00:00.000Z",
              },
            },
          }),
        ),
      ),
    );

    render(
      <LocaleProvider>
        <HelpPanel />
      </LocaleProvider>,
    );

    const copyBtn = await screen.findByTestId("help-copy-diagnostics");
    fireEvent.click(copyBtn);
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);

    pendingFail.reject(new Error("clipboard blocked"));
    const errorNotice = await screen.findByTestId("help-notice");
    expect(errorNotice.getAttribute("role")).toBe("alert");
    expect(errorNotice.className).toContain("text-text-destructive");
    expect(errorNotice.className).not.toContain("bg-status-success-tint");
    expect(errorNotice.textContent).toContain(
      "Unable to copy diagnostics from this browser.",
    );

    fireEvent.click(copyBtn);
    await waitFor(() => {
      const okNotice = screen.getByTestId("help-notice");
      expect(okNotice.getAttribute("role")).toBe("status");
      expect(okNotice.className).toContain("bg-status-success-tint");
      expect(okNotice.textContent).toContain(
        "System diagnostics copied to clipboard.",
      );
    });
    expect(writeText).toHaveBeenCalledTimes(2);
    cleanup();

    window.localStorage.setItem("muse.locale", "zh-CN");
    writeText.mockRejectedValueOnce(new Error("clipboard blocked zh"));
    render(
      <LocaleProvider>
        <HelpPanel />
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId("help-copy-diagnostics"));
    const zhErrorNotice = await screen.findByTestId("help-notice");
    expect(zhErrorNotice.getAttribute("role")).toBe("alert");
    expect(zhErrorNotice.textContent).toContain("当前浏览器无法复制诊断信息。");
  });
});
