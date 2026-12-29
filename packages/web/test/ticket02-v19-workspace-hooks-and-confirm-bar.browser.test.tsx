import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserSettingsPanel } from "../src/components/settings/browser-settings-panel";
import { ConfirmBar } from "../src/components/ui/confirm-bar";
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

function assertCleanSpinnerIcon(button: HTMLElement) {
  const icon = button.querySelector('svg[data-icon="inline-start"]');
  expect(icon).toBeTruthy();
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  const className = icon?.getAttribute("class") ?? "";
  expect(className).toContain("animate-spin");
  expect(className).not.toMatch(/(?<![\w-])(?:size-(?:\d|\[)|[hw]-(?:\d|\[))/);
  const rect = icon!.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(0);
  expect(rect.height).toBeGreaterThan(0);
}

describe("Ticket 02 v19 ConfirmBar shadcn/ui migration", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders shadcn Button controls for danger and default tones and invokes callbacks when idle", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <ConfirmBar
        testId="demo-confirm"
        message="Delete all items?"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const bar = screen.getByTestId("demo-confirm");
    expect(bar.getAttribute("role")).toBe("alertdialog");
    expect(bar.getAttribute("aria-label")).toBe("Delete all items?");

    const cancelBtn = within(bar).getByRole("button", { name: "Cancel" });
    const confirmBtn = within(bar).getByRole("button", { name: "Delete" });
    expect(cancelBtn.className).toContain("rounded-full");
    expect(cancelBtn.className).toContain("h-8");
    expect(cancelBtn.className).toContain("bg-transparent");
    expect(confirmBtn.className).toContain("rounded-full");
    expect(confirmBtn.className).toContain("h-8");
    expect(confirmBtn.className).toContain("bg-[var(--text-destructive)]");
    expect(confirmBtn.getAttribute("aria-busy")).toBe("false");
    expect(confirmBtn.querySelector(".animate-spin")).toBeNull();

    fireEvent.click(cancelBtn);
    fireEvent.click(confirmBtn);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmBar
        testId="demo-confirm"
        message="Proceed?"
        confirmLabel="Proceed"
        tone="default"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const defaultConfirm = within(screen.getByTestId("demo-confirm")).getByRole(
      "button",
      { name: "Proceed" },
    );
    expect(defaultConfirm.className).toContain("bg-[var(--accent-action)]");
    expect(defaultConfirm.getAttribute("aria-busy")).toBe("false");
  });

  it("sets aria-busy, disables both buttons, and renders a clean inline-start Spinner while busy", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmBar
        testId="busy-confirm"
        message="Clearing data…"
        confirmLabel="Clearing"
        cancelLabel="Cancel"
        busy
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const bar = screen.getByTestId("busy-confirm");
    const cancelBtn = within(bar).getByRole("button", { name: "Cancel" });
    const confirmBtn = within(bar).getByRole("button", { name: "Clearing" });

    expect(cancelBtn.hasAttribute("disabled")).toBe(true);
    expect(confirmBtn.hasAttribute("disabled")).toBe(true);
    expect(confirmBtn.getAttribute("aria-busy")).toBe("true");
    expect(cancelBtn.querySelector(".animate-spin")).toBeNull();
    assertCleanSpinnerIcon(confirmBtn);

    fireEvent.click(cancelBtn);
    fireEvent.click(confirmBtn);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("keeps BrowserSettingsPanel clear-cookies ConfirmBar working with live busy Spinner", async () => {
    const pendingClear = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              permissions: {
                visit: "allow",
                click: "allow",
                type: "allow",
                download: "ask",
                upload: "ask",
                clipboard: "ask",
              },
            }),
          );
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          return pendingClear.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    render(
      <LocaleProvider>
        <BrowserSettingsPanel />
      </LocaleProvider>,
    );

    const openConfirmBtn = await screen.findByTestId("browser-clear-cookies");
    fireEvent.click(openConfirmBtn);

    const confirmBar = await screen.findByTestId("browser-clear-cookies-confirm");
    const confirmBtn = within(confirmBar).getByRole("button", {
      name: "Clear cookies",
    });
    expect(confirmBtn.getAttribute("aria-busy")).toBe("false");
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const busyConfirm = within(confirmBar).getByRole("button", {
        name: "Clearing…",
      });
      expect(busyConfirm.getAttribute("aria-busy")).toBe("true");
      assertCleanSpinnerIcon(busyConfirm);
    });

    pendingClear.resolve(jsonResponse({ ok: true }));
    await waitFor(() =>
      expect(screen.queryByTestId("browser-clear-cookies-confirm")).toBeNull(),
    );
    expect(await screen.findByTestId("browser-settings-notice")).toBeTruthy();
  });
});
