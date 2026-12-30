import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebhookDto } from "@muse/shared";
import { DocumentEditor } from "../src/components/common/document-editor";
import { AlertBanner } from "../src/components/ui/alert-banner";
import {
  useNotificationWebhooks,
  type NotificationNotice,
} from "../src/hooks/use-notification-webhooks";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const SAMPLE_WEBHOOK: WebhookDto = {
  id: "wh-browser-1",
  name: "Primary Hook",
  url: "https://hooks.example/primary",
  enabled: true,
  template: null,
  headerNames: [],
  createdAt: "2026-12-30T00:00:00.000Z",
  updatedAt: "2026-12-30T00:00:00.000Z",
};

function WebhookErrorHarness() {
  const [, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<NotificationNotice | null>(null);
  const webhooks = useNotificationWebhooks({
    setBusy,
    setNotice,
    onLogsChanged: () => undefined,
  });

  return (
    <div>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="webhook-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <form onSubmit={webhooks.webhookActions.onSubmit}>
        <input
          data-testid="webhook-name"
          value={webhooks.name}
          onChange={(event) => webhooks.setName(event.target.value)}
        />
        <input
          data-testid="webhook-url"
          value={webhooks.url}
          onChange={(event) => webhooks.setUrl(event.target.value)}
        />
        <button type="submit" data-testid="webhook-submit">
          Save
        </button>
      </form>
      <button
        type="button"
        data-testid="webhook-delete"
        onClick={() => void webhooks.handleDeleteWebhook(SAMPLE_WEBHOOK)}
      >
        Delete
      </button>
    </div>
  );
}

interface XssWindow extends Window {
  __xss?: number;
}

function EditorHarness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <LocaleProvider>
      <DocumentEditor
        documentKey="paste-xss-check"
        revision={1}
        title="Paste Security Check"
        value={value}
        dirty={false}
        saving={false}
        onChange={setValue}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    </LocaleProvider>
  );
}

function dispatchRealPaste(target: HTMLElement, data: Record<string, string>): ClipboardEvent {
  const clipboardData = new DataTransfer();
  for (const [mime, value] of Object.entries(data)) {
    clipboardData.setData(mime, value);
  }
  const event = new ClipboardEvent("paste", {
    clipboardData,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.getSelection()?.removeAllRanges();
  delete (window as XssWindow).__xss;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v24 browser: DocumentEditor paste XSS defense", () => {
  it("sanitizes pasted malicious HTML in Chromium and preserves clean Markdown across source/visual toggles", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    render(<EditorHarness initial="Intro" />);

    const surface = screen.getByTestId("document-editor-content");
    const event = dispatchRealPaste(surface, {
      "text/html":
        '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><iframe src="https://evil.com">frame</iframe><img src="data:image/svg+xml,<svg onload=window.__xss=3>" alt="badimg"><a href="javascript:alert(1)">bad</a> <a href="https://example.com/ok">ok</a>',
    });

    expect(event.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("iframe")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(surface.querySelector('img[src^="data:"]')).toBeNull();
    expect(surface.querySelector('a[href="https://example.com/ok"]')?.textContent).toBe("ok");

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const source = screen.getByTestId("document-source") as HTMLTextAreaElement;
    expect(source.value).not.toContain("javascript:");
    expect(source.value).not.toContain("data:");
    expect(source.value).not.toContain("onerror");
    expect(source.value).not.toContain("<script");
    expect(source.value).toContain("[ok](https://example.com/ok)");
    expect(source.value).toContain("badimg");

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const restoredSurface = screen.getByTestId("document-editor-content");
    expect(restoredSurface.querySelector("script")).toBeNull();
    expect(restoredSurface.querySelector("[onerror]")).toBeNull();
    expect(restoredSurface.querySelector('a[href^="javascript:"]')).toBeNull();
    expect((window as XssWindow).__xss).toBeUndefined();
  });

  it("renders pasted text/plain HTML payloads literally without creating DOM elements or executing scripts", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    render(<EditorHarness initial="Base" />);

    const surface = screen.getByTestId("document-editor-content");
    const event = dispatchRealPaste(surface, {
      "text/plain": '<img src=x onerror="window.__xss=99">',
    });

    expect(event.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("img")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.textContent).toContain('<img src=x onerror="window.__xss=99">');
  });
});

describe("Ticket 02 v24 browser: useNotificationWebhooks localized errors", () => {
  it("renders localized Chinese error notices on create and delete failures in Chromium", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: "Unable to reach Muse Local Control Plane." },
            }),
            {
              status: 500,
              headers: { "content-type": "application/json" },
            },
          ),
      ),
    );

    render(
      <LocaleProvider>
        <WebhookErrorHarness />
      </LocaleProvider>,
    );

    fireEvent.change(screen.getByTestId("webhook-name"), {
      target: { value: "Alerts" },
    });
    fireEvent.change(screen.getByTestId("webhook-url"), {
      target: { value: "https://hooks.example/alerts" },
    });
    fireEvent.click(screen.getByTestId("webhook-submit"));
    await waitFor(() => {
      expect(screen.getByTestId("webhook-notice").textContent).toBe(
        "无法连接到 Muse 本地控制面。",
      );
    });

    fireEvent.click(screen.getByTestId("webhook-delete"));
    await waitFor(() => {
      expect(screen.getByTestId("webhook-notice").textContent).toBe(
        "无法连接到 Muse 本地控制面。",
      );
    });
  });
});
