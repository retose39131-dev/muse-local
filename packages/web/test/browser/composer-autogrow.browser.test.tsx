import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { LocaleProvider } from "../../src/lib/i18n";
import { ChatComposer } from "../../src/components/common/chat-composer";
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
}

function ComposerHarness({
  onSubmit = () => undefined,
  initialValue = "",
}: {
  onSubmit?: () => void;
  initialValue?: string;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <ChatComposer
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      placeholder="消息"
      attachLabel="添加附件"
      sendLabel="发送消息"
    />
  );
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  await page.viewport(1280, 900);
});

describe("Ticket 04 ChatComposer autogrow", () => {
  it("starts single-line at 34px without scrolling", () => {
    render(<ComposerHarness />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const height = Math.round(textarea.getBoundingClientRect().height);
    expect(height).toBe(34);
    expect(textarea.getAttribute("rows")).toBe("1");
    expect(getComputedStyle(textarea).overflowY).toBe("hidden");
    expect(textarea.scrollHeight).toBeLessThanOrEqual(textarea.clientHeight);
  });

  it("grows on Shift+Enter newlines, grows on multiline paste, and shrinks on deletion", () => {
    render(<ComposerHarness />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const baseHeight = Math.round(textarea.getBoundingClientRect().height);

    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    fireEvent.change(textarea, { target: { value: "第一行\n第二行" } });
    const twoLineHeight = Math.round(textarea.getBoundingClientRect().height);
    expect(twoLineHeight).toBeGreaterThan(baseHeight + 12);
    expect(twoLineHeight).toBe(58);

    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", "粘贴内容\n第二段");
    fireEvent.paste(textarea, { clipboardData: clipboard });
    fireEvent.change(textarea, {
      target: { value: "第一行\n第二行\n粘贴内容\n第二段" },
    });
    const fourLineHeight = Math.round(textarea.getBoundingClientRect().height);
    expect(fourLineHeight).toBeGreaterThan(twoLineHeight);
    expect(fourLineHeight).toBe(106);

    fireEvent.change(textarea, { target: { value: "第一行" } });
    const shrunkHeight = Math.round(textarea.getBoundingClientRect().height);
    expect(shrunkHeight).toBeLessThan(fourLineHeight);
    expect(shrunkHeight).toBe(34);
  });

  it("clamps long content at max height and scrolls internally", () => {
    render(<ComposerHarness />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const longContent = Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join(
      "\n",
    );
    fireEvent.change(textarea, { target: { value: longContent } });
    const height = Math.round(textarea.getBoundingClientRect().height);
    expect(height).toBe(128);
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    expect(getComputedStyle(textarea).overflowY).toBe("auto");

    fireEvent.change(textarea, { target: { value: "单行" } });
    expect(Math.round(textarea.getBoundingClientRect().height)).toBe(34);
    expect(getComputedStyle(textarea).overflowY).toBe("hidden");
    expect(textarea.scrollHeight).toBeLessThanOrEqual(textarea.clientHeight);
  });

  it("updates height during IME composition without submitting on Enter, then settles after composition end", () => {
    const onSubmit = vi.fn();
    render(<ComposerHarness onSubmit={onSubmit} />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;

    fireEvent.compositionStart(textarea);
    fireEvent.compositionUpdate(textarea, { data: "第一行" });
    fireEvent.change(textarea, { target: { value: "第一行\n第二行" } });
    expect(Math.round(textarea.getBoundingClientRect().height)).toBe(58);

    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.compositionEnd(textarea);
    fireEvent.change(textarea, {
      target: { value: "第一行\n第二行\n第三行" },
    });
    expect(Math.round(textarea.getBoundingClientRect().height)).toBe(82);
    expect(textarea.scrollHeight).toBeLessThanOrEqual(textarea.clientHeight);

    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("recalculates the viewport-aware cap on window resize", async () => {
    await page.viewport(1280, 300);
    render(<ComposerHarness />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    await waitFor(() => expect(window.innerHeight).toBe(300));

    const longContent = Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join(
      "\n",
    );
    fireEvent.change(textarea, { target: { value: longContent } });
    await waitFor(() =>
      expect(Math.round(textarea.getBoundingClientRect().height)).toBe(120),
    );
    expect(getComputedStyle(textarea).overflowY).toBe("auto");
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);

    await page.viewport(1280, 900);
    await waitFor(() =>
      expect(Math.round(textarea.getBoundingClientRect().height)).toBe(128),
    );
  });

  it("grows inside the mobile composer dock without covering the bottom nav or pushing send off-screen", async () => {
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

    const form = screen.getByTestId("chat-composer-form");
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const initialFormHeight = Math.round(form.getBoundingClientRect().height);
    expect(initialFormHeight).toBe(58);

    const multiline = Array.from({ length: 8 }, (_, i) => `移动端第 ${i + 1} 行`).join(
      "\n",
    );
    fireEvent.change(textarea, { target: { value: multiline } });

    const grownFormRect = form.getBoundingClientRect();
    expect(grownFormRect.height).toBeGreaterThan(initialFormHeight);
    expect(Math.round(textarea.getBoundingClientRect().height)).toBe(128);
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);

    // The mobile bottom nav capsule is 52px tall and sits 16px above the viewport.
    const navTop = 844 - 16 - 52;
    expect(grownFormRect.bottom).toBeLessThanOrEqual(navTop - 6);
    expect(grownFormRect.top).toBeGreaterThanOrEqual(0);

    const sendRect = screen.getByTestId("send-message").getBoundingClientRect();
    expect(sendRect.bottom).toBeLessThanOrEqual(844);
    expect(sendRect.top).toBeGreaterThanOrEqual(0);
    expect(sendRect.bottom).toBeLessThanOrEqual(grownFormRect.bottom);

    await page.viewport(390, 300);
    await waitFor(() =>
      expect(Math.round(textarea.getBoundingClientRect().height)).toBe(120),
    );
    const smallSendRect = screen.getByTestId("send-message").getBoundingClientRect();
    expect(smallSendRect.bottom).toBeLessThanOrEqual(300);
    expect(smallSendRect.top).toBeGreaterThanOrEqual(0);
  });
});
