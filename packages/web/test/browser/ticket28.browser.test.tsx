import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../src/lib/i18n";
import { Shell } from "../../src/components/shell";
import { AssistantDrawer } from "../../src/components/assistant-drawer";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 1;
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

const CORE_HEARTBEAT = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: 42,
  updatedAt: "2026-12-18T05:00:00.000Z",
  description: "每 30 分钟巡检一次的待办清单。",
  editable: true,
  isCore: true,
};

const PROFILE = {
  name: "Phoenix",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: "2026-12-18T10:00:00.000Z",
};

function stubShellFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/system-files") {
        return jsonResponse({ files: [CORE_HEARTBEAT] });
      }
      if (url.startsWith("/api/system-files/content")) {
        return jsonResponse({
          ...CORE_HEARTBEAT,
          content: "# HEARTBEAT.md\n\n- [ ] Check inbox",
          isBinary: false,
          mimeType: "text/markdown",
          truncated: false,
        });
      }
      if (url.startsWith("/api/artifacts")) return jsonResponse({ artifacts: [] });
      if (url.startsWith("/api/threads")) return jsonResponse({ threads: [] });
      if (url === "/api/system/overview") {
        return jsonResponse({
          version: "test",
          sandbox: { status: "online" },
          vault: { unlocked: true },
        });
      }
      if (url === "/api/assistant/profile") {
        return jsonResponse({ profile: PROFILE });
      }
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: PROFILE.updatedAt,
        });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
      if (url === "/api/assistant/soul") {
        return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: CORE_HEARTBEAT.updatedAt });
      }
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({ browser: { available: false } });
      }
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("Ticket 28 fullscreen DocumentEditor and deep links", () => {
  it("opens ?file= deep links fullscreen with a 720px prose column and hides the 280px sidebar", async () => {
    stubShellFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    window.history.replaceState({}, "", "/?file=HEARTBEAT.md");
    render(
      <LocaleProvider>
        <Shell
          session={{
            authenticated: true,
            owner: { id: 1, createdAt: "2026-12-18T10:00:00.000Z" },
          }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("HEARTBEAT.md");
    const sidebar = screen.getByTestId("sidebar");
    await waitFor(() =>
      expect(sidebar.getAttribute("data-collapsed")).toBe("true"),
    );
    await waitFor(() => {
      const width = screen.getByTestId("document-editor-content").getBoundingClientRect().width;
      expect(Math.round(width)).toBe(720);
    });
    const rail = screen.getByTestId("icon-rail");
    expect(Math.round(rail.getBoundingClientRect().width)).toBe(72);
    expect(rail.hasAttribute("data-print-hidden")).toBe(true);
    expect(sidebar.hasAttribute("data-print-hidden")).toBe(true);
    expect(
      screen
        .getByTestId("document-editor-header")
        .hasAttribute("data-print-hidden"),
    ).toBe(true);
    expect(sidebar.closest("[data-print-surface]")).toBeTruthy();
    expect(
      screen.getByTestId("main-scroll").parentElement?.hasAttribute("data-print-surface"),
    ).toBe(true);
    expect(window.location.search).toContain("file=HEARTBEAT.md");

    fireEvent.click(screen.getByTestId("document-back"));
    await screen.findByTestId("system-files-browser");
    await waitFor(() =>
      expect(sidebar.getAttribute("data-collapsed")).toBe("false"),
    );
    expect(window.location.search).not.toContain("file=");

    fireEvent.click(screen.getByTestId("system-file-row"));
    await screen.findByTestId("document-editor");
    await waitFor(() =>
      expect(sidebar.getAttribute("data-collapsed")).toBe("true"),
    );
    expect(window.location.search).toContain("file=HEARTBEAT.md");
  });
});

describe("Ticket 28 drawer header and identity geometry", () => {
  it("renders a 302px drawer header with the 128px avatar at y=70 and square identity cards", async () => {
    stubShellFetch();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );
    const header = await screen.findByTestId("assistant-drawer-header");
    const headerRect = header.getBoundingClientRect();
    expect(Math.round(headerRect.height)).toBe(302);
    const avatar = screen.getByTestId("assistant-avatar-edit");
    const avatarRect = avatar.getBoundingClientRect();
    expect(Math.round(avatarRect.width)).toBe(128);
    expect(Math.round(avatarRect.top)).toBe(70);

    fireEvent.click(screen.getByTestId("assistant-tab-2"));
    const soul = await screen.findByTestId("identity-soul-card");
    const memory = screen.getByTestId("identity-memory-card");
    const soulRect = soul.getBoundingClientRect();
    const memoryRect = memory.getBoundingClientRect();
    expect(Math.abs(soulRect.width - soulRect.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(memoryRect.width - memoryRect.height)).toBeLessThanOrEqual(1);
    expect(screen.queryByTestId("identity-edit-profile")).toBeNull();
  });
});

describe("Ticket 28 print stylesheet", () => {
  it("hides app shell, rail, toolbar and drawer under @media print", () => {
    const printRules: string[] = [];
    for (const sheet of [...document.styleSheets]) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of [...rules]) {
        if (rule instanceof CSSMediaRule && rule.conditionText.includes("print")) {
          for (const inner of [...rule.cssRules]) {
            printRules.push(inner.cssText);
          }
        }
      }
    }
    const combined = printRules.join("\n");
    expect(combined).toContain("[data-print-hidden]");
    expect(combined).toContain("[data-print-surface]");
    expect(combined).toContain("[data-print-document]");
    expect(combined).toContain("[data-print-column]");
  });
});
