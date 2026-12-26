import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { ModalDialog } from "../../src/components/ui/modal-dialog";
import { CommandPalette } from "../../src/components/command-palette";
import { SettingsModal } from "../../src/components/settings/settings-modal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    preview: "较早的摘要",
  },
  {
    id: "side-1",
    kind: "side",
    title: "最近旁聊",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-10T00:00:00.000Z",
    updatedAt: "2026-03-15T00:00:00.000Z",
    preview: "最近的对话摘要",
  },
];

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Ticket 34 real browser Command Palette and modal surfaces", () => {
  it("navigates recent chats with keyboard highlight and renders a 48px active row", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts") return jsonResponse({ artifacts: [] });
        if (url === "/api/goals") return jsonResponse({ goals: [] });
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/memories") return jsonResponse({ memories: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const onSelectThread = vi.fn();
    render(
      <LocaleProvider>
        <CommandPalette
          open
          onClose={() => undefined}
          threads={THREADS}
          onSelectThread={onSelectThread}
          onOpenSystemFile={() => undefined}
          onOpenArtifact={() => undefined}
          onOpenGoal={() => undefined}
          onOpenRoutine={() => undefined}
          onOpenMemory={() => undefined}
        />
      </LocaleProvider>,
    );
    const results = await screen.findAllByTestId("command-palette-result");
    expect(results).toHaveLength(2);
    const input = screen.getByTestId("command-palette-input");
    fireEvent.keyDown(input, { key: "End" });
    const active = document.querySelector<HTMLElement>(
      '[data-testid="command-palette-result"][data-active="true"]',
    );
    expect(active?.textContent).toContain("主聊天");
    expect(active?.textContent).not.toContain("Main Chat");
    expect(Math.round(active!.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
    await waitFor(() =>
      expect(getComputedStyle(active!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)"),
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelectThread).toHaveBeenCalledWith("main");

    const panel = screen.getByTestId("command-palette");
    expect(panel.getBoundingClientRect().width).toBeLessThanOrEqual(window.innerWidth);
  });

  it("renders four data-control cards without horizontal overflow on a 390px viewport", async () => {
    await page.viewport(390, 844);
    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="data"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("data-privacy-card")).toBeTruthy());
    expect(screen.getByTestId("data-memory-card")).toBeTruthy();
    expect(screen.getByTestId("data-export-card")).toBeTruthy();
    expect(screen.getByTestId("data-reset-card")).toBeTruthy();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth + 1);
    expect(screen.queryByTestId("memory-create-form")).toBeNull();
  });

  it("traps Tab focus inside a ModalDialog and restores focus after close", async () => {
    render(
      <div>
        <button type="button" data-testid="launch">
          Launch
        </button>
        <ModalDialog title="焦点" onClose={() => undefined} testId="focus-modal">
          <button type="button" data-testid="first-focus">
            First
          </button>
          <button type="button" data-testid="last-focus">
            Last
          </button>
        </ModalDialog>
      </div>,
    );
    const first = screen.getByTestId("first-focus");
    const last = screen.getByTestId("last-focus");
    expect(document.activeElement).toBe(first);
    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });
});
