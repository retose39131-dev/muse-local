import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserStateDto } from "@muse/shared";
import { DocumentEditableSurface } from "../src/components/common/document-editable-surface";
import { LiveBrowserPanel } from "../src/components/views/live-browser-panel";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

class FakeRfb {
  static instances: FakeRfb[] = [];
  viewOnly = true;
  pasted: string[] = [];

  constructor(
    public target: HTMLElement,
    public url: string,
  ) {
    FakeRfb.instances.push(this);
  }

  addEventListener(_name: string, _callback: () => void) {}

  clipboardPasteFrom(text: string) {
    this.pasted.push(text);
  }

  disconnect() {}
}

vi.mock("@novnc/novnc", () => ({ default: FakeRfb }));

const noopAsync = async () => true;

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function makeBrowser(overrides: Partial<BrowserStateDto> = {}): BrowserStateDto {
  return {
    available: true,
    availability: "ready",
    activeRunId: "run-1",
    activeThreadId: "main",
    url: "https://docs.example.com/guide",
    title: "Example Guide",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [],
    vncPath: "/api/browser/vnc",
    ...overrides,
  };
}

function readXssFlag(): unknown {
  return Reflect.get(window, "__xss");
}

function makeDataTransfer(values: Record<string, string>): DataTransfer {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(values)) {
    transfer.setData(type, value);
  }
  return transfer;
}

function dispatchPaste(
  target: HTMLElement,
  data: Record<string, string>,
): ClipboardEvent {
  const event = new ClipboardEvent("paste", {
    clipboardData: makeDataTransfer(data),
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchDrop(
  target: HTMLElement,
  data: Record<string, string>,
): DragEvent {
  const event = new DragEvent("drop", {
    dataTransfer: makeDataTransfer(data),
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

function placeCaretAtEnd(element: Node): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

afterEach(() => {
  cleanup();
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
  window.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(window, "__xss");
  FakeRfb.instances = [];
  vi.restoreAllMocks();
});

describe("Ticket 02 v26 browser: LiveBrowserPanel toolbar, takeover, and close behavior", () => {
  it("renders toolbar metadata and forwards stop, takeover, modal, and close callbacks", () => {
    setTestLocale("en");
    const onStop = vi.fn();
    const onToggleModal = vi.fn();
    const onClose = vi.fn();
    const onTakeover = vi.fn(noopAsync);
    const onRelease = vi.fn(noopAsync);
    const renderPanel = (actionPending: boolean, modal: boolean) => (
      <LocaleProvider>
        <LiveBrowserPanel
          browser={makeBrowser()}
          modal={modal}
          actionPending={actionPending}
          error={null}
          runTitle="Inspect docs"
          subtitle="Working · docs.example.com"
          host="docs.example.com"
          onToggleModal={onToggleModal}
          onClose={onClose}
          onTakeover={onTakeover}
          onRelease={onRelease}
          onStop={onStop}
          stopLabel="Stop Run"
        />
      </LocaleProvider>
    );

    const { rerender } = render(renderPanel(false, false));
    expect(screen.getByTestId("browser-run-context").textContent).toBe(
      "Inspect docs",
    );
    expect(screen.getByTestId("browser-header-host").textContent).toBe(
      "docs.example.com",
    );
    expect(screen.getByTestId("browser-run-subtitle").textContent).toBe(
      "Working · docs.example.com",
    );
    expect(screen.getByTestId("browser-page-title").textContent).toBe(
      "Example Guide",
    );
    expect(screen.getByTestId("browser-page-url").textContent).toBe(
      "https://docs.example.com/guide",
    );

    fireEvent.click(screen.getByTestId("browser-stop-run"));
    expect(onStop).toHaveBeenCalledTimes(1);
    const takeoverButton = screen.getByTestId("browser-takeover");
    expect(takeoverButton.getAttribute("aria-busy")).toBe("false");
    expect(takeoverButton.textContent).toContain("Take control of browser");
    fireEvent.click(takeoverButton);
    expect(onTakeover).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("browser-toggle-modal").getAttribute("aria-label"),
    ).toBe("Expand browser panel");
    fireEvent.click(screen.getByTestId("browser-toggle-modal"));
    expect(onToggleModal).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("browser-panel-close").getAttribute("aria-label"),
    ).toBe("Hide browser panel");
    fireEvent.click(screen.getByTestId("browser-panel-close"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(renderPanel(true, true));
    expect(
      screen.getByTestId("browser-exit-fullscreen").getAttribute("aria-label"),
    ).toBe("Exit fullscreen");
    const busyTakeover = screen.getByTestId("browser-takeover");
    expect(busyTakeover.getAttribute("aria-busy")).toBe("true");
    expect(busyTakeover.hasAttribute("disabled")).toBe(true);
    expect(busyTakeover.querySelector(".animate-spin")).not.toBeNull();
  });

  it("shows release and IME takeover bar when locked and forwards IME paste to VNC", async () => {
    setTestLocale("en");
    const onRelease = vi.fn(noopAsync);
    render(
      <LocaleProvider>
        <LiveBrowserPanel
          browser={makeBrowser({ takeoverLocked: true })}
          modal={false}
          actionPending={false}
          error={null}
          onToggleModal={() => undefined}
          onClose={() => undefined}
          onTakeover={noopAsync}
          onRelease={onRelease}
        />
      </LocaleProvider>,
    );

    await waitFor(() => expect(FakeRfb.instances.length).toBeGreaterThan(0));
    const releaseButton = screen.getByTestId("browser-release");
    expect(releaseButton.textContent).toContain("Return control to Muse");
    expect(releaseButton.getAttribute("aria-busy")).toBe("false");
    fireEvent.click(releaseButton);
    expect(onRelease).toHaveBeenCalledTimes(1);

    const input = screen.getByTestId("browser-ime-input");
    expect(input.getAttribute("placeholder")).toBe(
      "Chinese IME / text to paste into the remote browser",
    );
    fireEvent.change(input, { target: { value: "  hello IME  " } });
    fireEvent.submit(screen.getByTestId("browser-ime-form"));
    await waitFor(() =>
      expect(FakeRfb.instances[0]?.pasted).toEqual(["hello IME"]),
    );
  });

  it("hides header actions in embedded mode", () => {
    setTestLocale("en");
    render(
      <LocaleProvider>
        <LiveBrowserPanel
          browser={makeBrowser()}
          modal={false}
          embedded
          actionPending={false}
          error={null}
          onToggleModal={() => undefined}
          onClose={() => undefined}
          onTakeover={noopAsync}
          onRelease={noopAsync}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("browser-run-context").textContent).toBe("Browser");
    expect(screen.queryByTestId("browser-stop-run")).toBeNull();
    expect(screen.queryByTestId("browser-takeover")).toBeNull();
    expect(screen.queryByTestId("browser-toggle-modal")).toBeNull();
    expect(screen.queryByTestId("browser-panel-close")).toBeNull();
  });
});

describe("Ticket 02 v26 browser: DocumentEditableSurface paste and drop XSS sanitization", () => {
  it("sanitizes pasted malicious HTML in Chromium without executing scripts", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Start </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={onSelectionChange}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const paragraph = surface.querySelector("p");
    if (!paragraph) throw new Error("Initial paragraph missing");
    placeCaretAtEnd(paragraph);
    const event = dispatchPaste(surface, {
      "text/html":
        '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><iframe src="https://evil.example">frame</iframe><a href="javascript:alert(1)">bad</a> <a href="https://example.com/ok">ok</a>',
    });

    expect(event.defaultPrevented).toBe(true);
    expect(readXssFlag()).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("iframe")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(
      surface.querySelector('a[href="https://example.com/ok"]')?.textContent,
    ).toBe("ok");
    expect(onInput).toHaveBeenCalledWith(
      "Start bad [ok](https://example.com/ok)",
    );
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it("sanitizes dropped malicious HTML and blocks readOnly paste/drop", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Drop </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={() => undefined}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const paragraph = surface.querySelector("p");
    if (!paragraph) throw new Error("Initial paragraph missing");
    placeCaretAtEnd(paragraph);
    const dropEvent = dispatchDrop(surface, {
      "text/html":
        '<img src=x onerror="window.__xss=3"><script>window.__xss=4</script><a href="https://example.com/drop-ok">dropped</a>',
    });

    expect(dropEvent.defaultPrevented).toBe(true);
    expect(readXssFlag()).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(
      surface.querySelector('a[href="https://example.com/drop-ok"]')
        ?.textContent,
    ).toBe("dropped");
    expect(onInput).toHaveBeenCalledWith(
      "Drop [dropped](https://example.com/drop-ok)",
    );

    onInput.mockClear();
    cleanup();
    const lockedRef = createRef<HTMLDivElement>();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Locked</p>"
        readOnly
        contentRef={lockedRef}
        onInput={onInput}
        onSelectionChange={() => undefined}
      />,
    );
    const lockedSurface = screen.getByTestId("document-editor-content");
    const lockedPaste = dispatchPaste(lockedSurface, {
      "text/html": "<p>Nope</p>",
    });
    const lockedDrop = dispatchDrop(lockedSurface, {
      "text/plain": "Nope",
    });
    expect(lockedPaste.defaultPrevented).toBe(true);
    expect(lockedDrop.defaultPrevented).toBe(true);
    expect(onInput).not.toHaveBeenCalled();
    expect(lockedSurface.textContent).toBe("Locked");
  });
});
