import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../src/lib/i18n";
import { AssistantDrawer } from "../src/components/assistant-drawer";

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

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const PROFILE = {
  name: "Phoenix",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: "2026-12-18T10:00:00.000Z",
};

const SYSTEM_FILES = {
  files: [
    {
      name: "SOUL.md",
      path: "SOUL.md",
      kind: "file",
      size: 10,
      updatedAt: "2026-01-02T03:04:05.000Z",
      description: null,
      editable: true,
      isCore: true,
    },
    {
      name: "MEMORY.md",
      path: "MEMORY.md",
      kind: "file",
      size: 10,
      updatedAt: "2026-03-04T05:06:07.000Z",
      description: null,
      editable: true,
      isCore: true,
    },
    {
      name: "IDENTITY.md",
      path: "IDENTITY.md",
      kind: "file",
      size: 10,
      updatedAt: "2026-05-06T07:08:09.000Z",
      description: null,
      editable: true,
      isCore: true,
    },
  ],
};

function stubDrawerFetch(inbox: unknown) {
  let inboxCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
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
        return jsonResponse({
          soulMarkdown: "# SOUL",
          updatedAt: "2026-12-18T10:00:00.000Z",
        });
      }
      if (url === "/api/system-files") return jsonResponse(SYSTEM_FILES);
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url === "/api/system/overview") {
        return jsonResponse({ version: "test", sandbox: { status: "online" } });
      }
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({ browser: { available: false } });
      }
      if (url.startsWith("/api/connectors/gmail/inbox")) {
        inboxCalls += 1;
        return jsonResponse(inbox);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return { getInboxCalls: () => inboxCalls };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
});

describe("Ticket 28 right drawer identity and email tabs", () => {
  it("shows real SOUL/MEMORY timestamps and opens the matching System Files", async () => {
    stubDrawerFetch({ connected: false, accountEmail: null, messages: [] });
    const onOpenSystemFile = vi.fn();
    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          onOpenSystemFile={onOpenSystemFile}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("assistant-tab-2"));
    const soul = await screen.findByTestId("identity-soul-card");
    const memory = screen.getByTestId("identity-memory-card");
    await waitFor(() => expect(soul.textContent).toContain("01.02.26"));
    expect(soul.textContent).toContain("01.02.26");
    expect(memory.textContent).toContain("03.04.26");
    expect(soul.textContent).not.toContain("12.18.26");
    expect(screen.queryByTestId("identity-edit-profile")).toBeNull();
    expect(
      screen.queryByText(/SOUL 塑造人格与边界/),
    ).toBeNull();

    fireEvent.click(soul);
    expect(onOpenSystemFile).toHaveBeenLastCalledWith("SOUL.md");
    fireEvent.click(memory);
    expect(onOpenSystemFile).toHaveBeenLastCalledWith("MEMORY.md");
    fireEvent.click(screen.getByTestId("identity-edit-identity"));
    expect(onOpenSystemFile).toHaveBeenLastCalledWith("IDENTITY.md");
  });

  it("refreshes SOUL/MEMORY dates on system_file.updated realtime events", async () => {
    let files = [
      ...SYSTEM_FILES.files,
    ];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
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
          return jsonResponse({ soulMarkdown: "# SOUL", updatedAt: PROFILE.updatedAt });
        }
        if (url === "/api/system-files") return jsonResponse({ files });
        if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
        if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
        if (url === "/api/system/overview") {
          return jsonResponse({ version: "test", sandbox: { status: "online" } });
        }
        if (url === "/api/connectors") return jsonResponse({ connectors: [], permissions: {} });
        if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: { available: false } });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("assistant-tab-2"));
    const soul = await screen.findByTestId("identity-soul-card");
    await waitFor(() => expect(soul.textContent).toContain("01.02.26"));

    files = files.map((file) =>
      file.name === "SOUL.md"
        ? { ...file, updatedAt: "2026-06-07T08:09:10.000Z" }
        : file,
    );
    FakeWebSocket.instances.at(-1)?.emit({
      type: "system_file.updated",
      path: "SOUL.md",
      name: "SOUL.md",
      updatedAt: "2026-06-07T08:09:10.000Z",
      isCore: true,
    });
    await waitFor(() => expect(soul.textContent).toContain("06.07.26"));
  });

  it("shows a crisp Gmail connect empty state without cloud computer or connector cards", async () => {
    stubDrawerFetch({ connected: false, accountEmail: null, messages: [] });
    const onOpenSettings = vi.fn();
    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          onOpenSettings={onOpenSettings}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("assistant-tab-3"));
    await screen.findByTestId("email-inbox-disconnected");
    expect(screen.getByText("尚未连接 Gmail 收件箱")).toBeTruthy();
    expect(screen.queryByText("云电脑")).toBeNull();
    expect(screen.queryByTestId("drawer-open-browser")).toBeNull();
    expect(screen.queryByTestId("drawer-open-connectors")).toBeNull();
    expect(screen.queryByTestId("email-inbox-panel")?.textContent).not.toContain(
      "连接器",
    );

    fireEvent.click(screen.getByTestId("email-inbox-connect"));
    expect(onOpenSettings).toHaveBeenLastCalledWith("connectors");
    fireEvent.click(screen.getByTestId("drawer-email-settings"));
    expect(onOpenSettings).toHaveBeenLastCalledWith("connectors");
  });

  it("renders real recent emails, refreshes and discusses a selected message", async () => {
    const fetchState = stubDrawerFetch({
      connected: true,
      accountEmail: "owner@example.com",
      messages: [
        {
          id: "msg-1",
          threadId: "thread-msg-1",
          sender: "Alice <alice@example.com>",
          subject: "Welcome",
          snippet: "Snippet for msg-1",
          date: "2026-04-01T08:00:00.000Z",
        },
      ],
    });
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <AssistantDrawer
          open
          onClose={() => undefined}
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("assistant-tab-3"));
    const item = await screen.findByTestId("email-inbox-item");
    expect(item.textContent).toContain("Alice <alice@example.com>");
    expect(item.textContent).toContain("Welcome");
    expect(item.textContent).toContain("Snippet for msg-1");
    expect(fetchState.getInboxCalls()).toBe(1);

    fireEvent.click(screen.getByTestId("drawer-email-refresh"));
    await waitFor(() => expect(fetchState.getInboxCalls()).toBe(2));

    fireEvent.click(screen.getByTestId("email-inbox-item"));
    expect(screen.getByTestId("email-inbox-detail").textContent).toContain(
      "Snippet for msg-1",
    );
    expect(onSendPrompt).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("Welcome");
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("Alice");

    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    expect(onSendPrompt.mock.calls[1]?.[0]).toContain("Welcome");
    expect(onSendPrompt.mock.calls[1]?.[0]).toContain("Alice");
    expect(onSendPrompt.mock.calls[1]?.[0]).toContain("起草");

    fireEvent.click(screen.getByTestId("email-detail-back"));
    expect(screen.queryByTestId("email-inbox-detail")).toBeNull();
    expect(screen.getByTestId("email-inbox-item")).toBeTruthy();
  });
});
