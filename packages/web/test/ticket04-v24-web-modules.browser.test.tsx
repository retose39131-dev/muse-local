import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  OwnerSessionDto,
  PasskeyDto,
  UsageOverviewResponse,
  WebhookDto,
} from "@muse/shared";
import { DocumentEditorHeader } from "../src/components/common/document-editor-header";
import { DevicesPanel, WalletPanel } from "../src/components/settings/devices-wallet-panels";
import { AlertBanner } from "../src/components/ui/alert-banner";
import { PasskeySettingsPanel } from "../src/components/views/passkey-settings-panel";
import {
  useNotificationWebhooks,
  type NotificationNotice,
} from "../src/hooks/use-notification-webhooks";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";
import type { MarkdownHeadingItem } from "../src/lib/markdown-outline";

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function makePasskey(overrides: Partial<PasskeyDto> = {}): PasskeyDto {
  return {
    id: "pk-browser-1",
    name: "MacBook Touch ID",
    transports: ["internal"],
    deviceType: "multiDevice",
    backedUp: true,
    createdAt: "2026-12-30T08:00:00.000Z",
    lastUsedAt: null,
    ...overrides,
  };
}

function makeWebhook(overrides: Partial<WebhookDto> = {}): WebhookDto {
  return {
    id: "wh-browser-1",
    name: "Primary Hook",
    url: "https://hooks.example/primary",
    enabled: true,
    template: null,
    headerNames: ["Authorization"],
    createdAt: "2026-12-30T08:00:00.000Z",
    updatedAt: "2026-12-30T08:00:00.000Z",
    ...overrides,
  };
}

function makeSession(overrides: Partial<OwnerSessionDto> = {}): OwnerSessionDto {
  return {
    id: "sess-browser-1",
    createdAt: "2026-12-30T08:00:00.000Z",
    lastSeenAt: "2026-12-30T09:00:00.000Z",
    expiresAt: "2027-01-30T08:00:00.000Z",
    current: true,
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0",
    ...overrides,
  };
}

function makeUsageOverview(exceeded = false): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 25,
      maxCostPerRunUsd: 5,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      updatedAt: "2026-12-30T09:00:00.000Z",
    },
    totals: {
      inputTokens: 12000,
      outputTokens: 3400,
      costUsd: exceeded ? 120.25 : 12.5,
      calls: 42,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 400,
      outputTokens: 120,
      costUsd: 0.0025,
      calls: 3,
      limitUsd: 10,
      ratio: 0.00025,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 12000,
      outputTokens: 3400,
      costUsd: exceeded ? 120.25 : 12.5,
      calls: 42,
      limitUsd: 100,
      ratio: exceeded ? 1.2025 : 0.125,
      exceeded,
    },
    byDay: [],
    byModel: [],
    byRole: [],
    byThread: [],
    byRoutine: [],
  };
}

function WebhookHarness() {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<NotificationNotice | null>(null);
  const webhooks = useNotificationWebhooks({
    setBusy,
    setNotice,
    onLogsChanged: () => undefined,
  });

  return (
    <div data-busy={busy ?? ""}>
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
        <input
          type="checkbox"
          data-testid="webhook-clear-headers"
          checked={webhooks.clearHeaders}
          onChange={(event) => webhooks.setClearHeaders(event.target.checked)}
        />
        <span data-testid="webhook-editing-id">{webhooks.editingId ?? ""}</span>
        <button type="submit" data-testid="webhook-submit">
          Save
        </button>
      </form>
      <div data-testid="webhook-list">
        {webhooks.webhooks.map((hook) => (
          <div key={hook.id} data-testid="webhook-item">
            <span>{hook.name}</span>
            <button
              type="button"
              data-testid={`webhook-edit-${hook.id}`}
              onClick={() => webhooks.webhookActions.onEdit(hook)}
            >
              Edit
            </button>
            <button
              type="button"
              data-testid={`webhook-test-${hook.id}`}
              onClick={() => void webhooks.webhookActions.onTest(hook)}
            >
              Test
            </button>
            <button
              type="button"
              data-testid={`webhook-delete-${hook.id}`}
              onClick={() => void webhooks.webhookActions.onDelete(hook)}
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function DocumentHeaderHarness({
  onCommand,
  onSelectOutlineHeading,
  onMenuSelect,
  onDiscussSelection,
}: {
  onCommand: (command: string, argument?: string) => void;
  onSelectOutlineHeading: (heading: MarkdownHeadingItem) => void;
  onMenuSelect: (id: string) => void;
  onDiscussSelection: (selectedText: string) => void;
}) {
  const [outlinePosition, setOutlinePosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [selectionQuote, setSelectionQuote] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>({ text: "Important quote", top: 140, left: 160 });

  return (
    <DocumentEditorHeader
      title="SOUL.md"
      dirty={false}
      saving={false}
      readOnly={false}
      canDelete={true}
      sideChatOpen={false}
      showSource={false}
      copied={false}
      stats={{ words: 88, characters: 420, readingMinutes: 1 }}
      outline={[
        { id: "overview", level: 1, text: "Overview", line: 1, occurrence: 0 },
        { id: "details", level: 2, text: "Details", line: 5, occurrence: 0 },
      ]}
      activeHeadingId="overview"
      outlinePosition={outlinePosition}
      menuPosition={menuPosition}
      selectionQuote={selectionQuote}
      onBack={() => undefined}
      onToggleSideChat={() => undefined}
      onCommand={onCommand}
      onOutlinePositionChange={setOutlinePosition}
      onMenuPositionChange={setMenuPosition}
      onSave={() => undefined}
      onSelectOutlineHeading={onSelectOutlineHeading}
      onMenuSelect={(id) => {
        setMenuPosition(null);
        onMenuSelect(id);
      }}
      onDiscussSelection={onDiscussSelection}
      onClearSelectionQuote={() => setSelectionQuote(null)}
    />
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v24 browser: decomposed Web modules", () => {
  it("renders PasskeyRow busy spinner during rename and delete inside PasskeySettingsPanel", async () => {
    setTestLocale("en");
    let passkeys: PasskeyDto[] = [makePasskey()];
    const pendingRename = createDeferred<Response>();
    const pendingDelete = createDeferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/passkeys" && method === "GET") {
          return jsonResponse({ passkeys });
        }
        if (url === "/api/auth/passkeys/pk-browser-1" && method === "PATCH") {
          return pendingRename.promise;
        }
        if (url === "/api/auth/passkeys/pk-browser-1" && method === "DELETE") {
          return pendingDelete.promise;
        }
        return jsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    render(
      <LocaleProvider>
        <PasskeySettingsPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("passkey-count").textContent).toContain(
        "1 registered",
      ),
    );
    expect(screen.getByTestId("passkey-name").textContent).toBe(
      "MacBook Touch ID",
    );

    fireEvent.click(screen.getByTestId("passkey-rename"));
    const input = screen.getByTestId("passkey-rename-input");
    fireEvent.change(input, { target: { value: "Desk Key" } });
    fireEvent.click(screen.getByTestId("passkey-rename-save"));

    const saveBtn = screen.getByTestId("passkey-rename-save");
    expect(saveBtn.getAttribute("aria-busy")).toBe("true");
    expect(saveBtn.hasAttribute("disabled")).toBe(true);
    expect(saveBtn.querySelector(".animate-spin")).not.toBeNull();

    const renamed = makePasskey({ name: "Desk Key" });
    passkeys = [renamed];
    pendingRename.resolve(jsonResponse({ passkey: renamed }));

    await waitFor(() =>
      expect(screen.getByTestId("passkey-name").textContent).toBe("Desk Key"),
    );
    expect(screen.getByTestId("passkey-notice").textContent).toContain(
      "Passkey renamed.",
    );

    fireEvent.click(screen.getByTestId("passkey-delete"));
    const deleteBtn = screen.getByTestId("passkey-delete");
    expect(deleteBtn.getAttribute("aria-busy")).toBe("true");
    expect(deleteBtn.hasAttribute("disabled")).toBe(true);
    expect(deleteBtn.querySelector(".animate-spin")).not.toBeNull();

    passkeys = [];
    pendingDelete.resolve(jsonResponse(null, 204));
    expect(await screen.findByTestId("passkey-empty")).toBeTruthy();
  });

  it("drives useNotificationWebhooks create, edit preserve/clear, test, delete, and localized errors in Chromium", async () => {
    setTestLocale("zh-CN");
    let storedHooks: WebhookDto[] = [];
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
    let failDelete = false;
    let testOk = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        const body =
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as unknown)
            : undefined;
        requests.push({ url, method, body });

        if (url === "/api/notifications/webhooks" && method === "GET") {
          return jsonResponse({ webhooks: storedHooks });
        }
        if (url === "/api/notifications/webhooks" && method === "POST") {
          const created = makeWebhook();
          storedHooks = [created];
          return jsonResponse({ webhook: created }, 201);
        }
        if (url === "/api/notifications/webhooks/wh-browser-1" && method === "PUT") {
          const patch = body as Partial<WebhookDto> & { headers?: null };
          const updated = makeWebhook({
            ...storedHooks[0]!,
            name: patch.name ?? storedHooks[0]!.name,
            headerNames: patch.headers === null ? [] : ["Authorization"],
          });
          storedHooks = [updated];
          return jsonResponse({ webhook: updated });
        }
        if (url === "/api/notifications/webhooks/wh-browser-1/test" && method === "POST") {
          return testOk
            ? jsonResponse({ ok: true, statusCode: 204 })
            : jsonResponse({ ok: false, error: "Something went wrong" });
        }
        if (url === "/api/notifications/webhooks/wh-browser-1" && method === "DELETE") {
          if (failDelete) {
            return jsonResponse({ error: { message: "Something went wrong" } }, 500);
          }
          storedHooks = [];
          return jsonResponse(null, 204);
        }
        return jsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    render(
      <LocaleProvider>
        <WebhookHarness />
      </LocaleProvider>,
    );

    // Create.
    fireEvent.change(screen.getByTestId("webhook-name"), {
      target: { value: "Primary Hook" },
    });
    fireEvent.change(screen.getByTestId("webhook-url"), {
      target: { value: "https://hooks.example/primary" },
    });
    fireEvent.click(screen.getByTestId("webhook-submit"));
    expect(await screen.findByTestId("webhook-edit-wh-browser-1")).toBeTruthy();

    // Edit with blank headers -> preserves Vault headers.
    fireEvent.click(screen.getByTestId("webhook-edit-wh-browser-1"));
    fireEvent.change(screen.getByTestId("webhook-name"), {
      target: { value: "Primary Renamed" },
    });
    fireEvent.click(screen.getByTestId("webhook-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-editing-id").textContent).toBe(""),
    );
    const firstPut = requests.find(
      (req) => req.url === "/api/notifications/webhooks/wh-browser-1" && req.method === "PUT",
    );
    expect(firstPut?.body).not.toHaveProperty("headers");

    // Edit with clearHeaders -> sends headers: null.
    fireEvent.click(screen.getByTestId("webhook-edit-wh-browser-1"));
    fireEvent.click(screen.getByTestId("webhook-clear-headers"));
    fireEvent.click(screen.getByTestId("webhook-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-editing-id").textContent).toBe(""),
    );
    const puts = requests.filter(
      (req) => req.url === "/api/notifications/webhooks/wh-browser-1" && req.method === "PUT",
    );
    expect(puts[1]?.body).toMatchObject({ headers: null });

    // Test failure + success localized notices.
    fireEvent.click(screen.getByTestId("webhook-test-wh-browser-1"));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-notice").textContent).toContain(
        "出现了一些问题",
      ),
    );
    testOk = true;
    fireEvent.click(screen.getByTestId("webhook-test-wh-browser-1"));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-notice").textContent).toContain("204"),
    );

    // Localized caught error notice.
    failDelete = true;
    fireEvent.click(screen.getByTestId("webhook-delete-wh-browser-1"));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-notice").textContent).toContain(
        "出现了一些问题",
      ),
    );

    // Delete currently edited webhook exits edit mode.
    failDelete = false;
    fireEvent.click(screen.getByTestId("webhook-edit-wh-browser-1"));
    expect(screen.getByTestId("webhook-editing-id").textContent).toBe(
      "wh-browser-1",
    );
    fireEvent.click(screen.getByTestId("webhook-delete-wh-browser-1"));
    await waitFor(() =>
      expect(screen.queryByTestId("webhook-item")).toBeNull(),
    );
    expect(screen.getByTestId("webhook-editing-id").textContent).toBe("");
  });

  it("handles DocumentEditorHeader toolbar, outline popover, more menu, and selection discuss in Chromium", async () => {
    setTestLocale("en");
    const onCommand = vi.fn();
    const onSelectOutlineHeading = vi.fn();
    const onMenuSelect = vi.fn();
    const onDiscussSelection = vi.fn();

    render(
      <LocaleProvider>
        <DocumentHeaderHarness
          onCommand={onCommand}
          onSelectOutlineHeading={onSelectOutlineHeading}
          onMenuSelect={onMenuSelect}
          onDiscussSelection={onDiscussSelection}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("document-word-stats").textContent).toBe(
      "88 words · 420 chars · 1 min read",
    );
    expect(screen.getByTestId("document-editor-header").children).toHaveLength(
      3,
    );

    fireEvent.click(screen.getByTestId("document-toolbar-bold"));
    expect(onCommand).toHaveBeenCalledWith("bold");

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const outlineItems = await screen.findAllByTestId("document-outline-item");
    expect(outlineItems).toHaveLength(2);
    fireEvent.click(outlineItems[1]!);
    expect(onSelectOutlineHeading).toHaveBeenCalledWith({
      id: "details",
      level: 2,
      text: "Details",
      line: 5,
      occurrence: 0,
    });
    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("document-more-menu"));
    const revertBtn = await screen.findByTestId("document-menu-revert");
    expect(revertBtn.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("document-menu-source"));
    expect(onMenuSelect).toHaveBeenCalledWith("source");

    fireEvent.click(screen.getByTestId("document-selection-discuss"));
    expect(onDiscussSelection).toHaveBeenCalledWith("Important quote");
    await waitFor(() =>
      expect(screen.queryByTestId("document-selection-discuss")).toBeNull(),
    );
  });

  it("handles DevicesPanel deferred bulk revoke and WalletPanel budget states in Chromium", async () => {
    setTestLocale("en");
    const current = makeSession();
    const other = makeSession({
      id: "sess-browser-2",
      current: false,
      userAgent: "Mozilla/5.0 (Windows NT 10.0) Edg/130.0",
    });
    const pendingBulk = createDeferred<Response>();
    let exceeded = false;
    const onOpenUsage = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/sessions" && method === "GET") {
          return jsonResponse({ sessions: [current, other] });
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return pendingBulk.promise;
        }
        if (url === "/api/usage/overview" && method === "GET") {
          return jsonResponse(makeUsageOverview(exceeded));
        }
        return jsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    const devicesRender = render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    const bulkBtn = await screen.findByTestId("sessions-revoke-others");
    expect(screen.getAllByTestId("session-row")).toHaveLength(2);
    fireEvent.click(bulkBtn);

    expect(bulkBtn.getAttribute("aria-busy")).toBe("true");
    expect(bulkBtn.hasAttribute("disabled")).toBe(true);
    expect(bulkBtn.querySelector(".animate-spin")).not.toBeNull();
    for (const row of screen.getAllByTestId("session-row")) {
      expect(row.querySelector("button")?.hasAttribute("disabled")).toBe(true);
    }

    pendingBulk.resolve(jsonResponse({ revoked: 1 }));
    await waitFor(() =>
      expect(screen.getAllByTestId("session-row")).toHaveLength(1),
    );
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
    expect(screen.getByTestId("sessions-notice").textContent).toContain(
      "Signed out 1 other device.",
    );
    devicesRender.unmount();

    const walletRender = render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    const spend = await screen.findByTestId("wallet-month-spend");
    expect(spend.textContent).toContain("$12.5000 / $100.0000");
    expect(spend.textContent).toContain("Within budget");
    fireEvent.click(screen.getByTestId("wallet-open-usage"));
    expect(onOpenUsage).toHaveBeenCalledTimes(1);
    walletRender.unmount();

    exceeded = true;
    render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    expect(
      (await screen.findByTestId("wallet-month-spend")).textContent,
    ).toContain("Budget exceeded");
  });
});
