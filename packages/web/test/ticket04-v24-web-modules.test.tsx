import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { FormEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  OwnerSessionDto,
  PasskeyDto,
  UsageOverviewResponse,
  WebhookDto,
} from "@muse/shared";
import {
  deviceLabel as DirectDeviceLabel,
  DevicesPanel as DirectDevicesPanel,
  formatSessionTime as DirectFormatSessionTime,
  SessionRow,
  shortBrowserLabel as DirectShortBrowserLabel,
} from "../src/components/settings/devices-panel";
import {
  clampUsagePercent,
  deviceLabel,
  DevicesPanel,
  formatSessionTime,
  formatUsd,
  shortBrowserLabel,
  WalletPanel,
} from "../src/components/settings/devices-wallet-panels";
import {
  clampUsagePercent as DirectClampUsagePercent,
  formatUsd as DirectFormatUsd,
  WalletPanel as DirectWalletPanel,
} from "../src/components/settings/wallet-panel";
import {
  useNotificationWebhooks,
  type NotificationNotice,
} from "../src/hooks/use-notification-webhooks";
import { useWebhookFormState } from "../src/hooks/use-webhook-form-state";
import {
  buildDocumentEditorMenuItems,
  DocumentEditorActions,
  DocumentEditorOverlays,
} from "../src/components/common/document-editor-actions";
import { DocumentEditorHeader } from "../src/components/common/document-editor-header";
import {
  formatPasskeyTimestamp,
  PasskeyRow,
  passkeyTransportLabel,
} from "../src/components/settings/passkey-row";
import { PasskeySettingsPanel } from "../src/components/views/passkey-settings-panel";
import { LocaleProvider, setCurrentLocale, translateText } from "../src/lib/i18n";

function makePasskey(overrides: Partial<PasskeyDto> = {}): PasskeyDto {
  return {
    id: "pk-1",
    name: "MacBook Touch ID",
    transports: ["internal", "hybrid"],
    deviceType: "multiDevice",
    backedUp: true,
    createdAt: "2026-12-30T08:00:00.000Z",
    lastUsedAt: "2026-12-30T09:00:00.000Z",
    ...overrides,
  };
}

const en = (text: string, vars?: Record<string, string | number>) =>
  translateText("en", text, vars);
const zh = (text: string, vars?: Record<string, string | number>) =>
  translateText("zh-CN", text, vars);

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

afterEach(() => {
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 04 v24 Slice 1: PasskeyRow & helpers", () => {
  it("formats passkey transport labels and timestamps in en and zh-CN", () => {
    expect(passkeyTransportLabel("internal", en)).toBe("This device");
    expect(passkeyTransportLabel("hybrid", en)).toBe("Phone / tablet");
    expect(passkeyTransportLabel("usb", en)).toBe("USB key");
    expect(passkeyTransportLabel("nfc", en)).toBe("NFC key");
    expect(passkeyTransportLabel("ble", en)).toBe("Bluetooth key");
    expect(passkeyTransportLabel("smart-card", en)).toBe("smart-card");

    expect(passkeyTransportLabel("internal", zh)).toBe("本设备");
    expect(passkeyTransportLabel("usb", zh)).toBe("USB 密钥");

    expect(formatPasskeyTimestamp(null, en)).toBe("Never used");
    expect(formatPasskeyTimestamp(null, zh)).toBe("从未使用");

    setCurrentLocale("en");
    const formatted = formatPasskeyTimestamp("2026-12-30T08:00:00.000Z", en);
    expect(formatted).not.toBe("2026-12-30T08:00:00.000Z");
    expect(formatted.length).toBeGreaterThan(0);

    expect(formatPasskeyTimestamp("not-a-timestamp", en)).toBe(
      "not-a-timestamp",
    );
  });

  it("renders read-only passkey metadata and triggers rename/delete callbacks", () => {
    setTestLocale("en");
    const passkey = makePasskey();
    const onStartRename = vi.fn();
    const onDelete = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <PasskeyRow
          passkey={passkey}
          editing={false}
          deleting={false}
          renaming={false}
          renameDraft=""
          onRenameDraftChange={() => undefined}
          onStartRename={onStartRename}
          onCommitRename={() => undefined}
          onCancelRename={() => undefined}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );

    const card = screen.getByTestId("passkey-card");
    expect(card.getAttribute("data-passkey-id")).toBe("pk-1");
    expect(screen.getByTestId("passkey-name").textContent).toBe(
      "MacBook Touch ID",
    );
    expect(card.textContent).toContain("Synced passkey");
    expect(card.textContent).toContain("This device, Phone / tablet");

    fireEvent.click(screen.getByTestId("passkey-rename"));
    expect(onStartRename).toHaveBeenCalledWith(passkey);

    fireEvent.click(screen.getByTestId("passkey-delete"));
    expect(onDelete).toHaveBeenCalledWith(passkey);

    const deviceBound = makePasskey({
      id: "pk-2",
      deviceType: "singleDevice",
      transports: [],
      lastUsedAt: null,
    });
    rerender(
      <LocaleProvider>
        <PasskeyRow
          passkey={deviceBound}
          editing={false}
          deleting={false}
          renaming={false}
          renameDraft=""
          onRenameDraftChange={() => undefined}
          onStartRename={onStartRename}
          onCommitRename={() => undefined}
          onCancelRename={() => undefined}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("passkey-card").textContent).toContain(
      "Device-bound passkey",
    );
    expect(screen.getByTestId("passkey-card").textContent).toContain(
      "Authenticator",
    );
  });

  it("shows busy spinner and disables actions while deleting", () => {
    setTestLocale("en");
    render(
      <LocaleProvider>
        <PasskeyRow
          passkey={makePasskey()}
          editing={false}
          deleting={true}
          renaming={false}
          renameDraft=""
          onRenameDraftChange={() => undefined}
          onStartRename={() => undefined}
          onCommitRename={() => undefined}
          onCancelRename={() => undefined}
          onDelete={() => undefined}
        />
      </LocaleProvider>,
    );

    const deleteBtn = screen.getByTestId("passkey-delete");
    expect(deleteBtn.getAttribute("aria-busy")).toBe("true");
    expect(deleteBtn.hasAttribute("disabled")).toBe(true);
    expect(deleteBtn.querySelector(".animate-spin")).not.toBeNull();
    expect(screen.getByTestId("passkey-rename").hasAttribute("disabled")).toBe(
      true,
    );
  });

  it("handles inline rename editing, keyboard shortcuts, empty validation, and saving spinner", () => {
    setTestLocale("en");
    const passkey = makePasskey();
    const onRenameDraftChange = vi.fn();
    const onCommitRename = vi.fn();
    const onCancelRename = vi.fn();

    const onParentKeyDown = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <div onKeyDown={onParentKeyDown}>
          <PasskeyRow
            passkey={passkey}
            editing={true}
            deleting={false}
            renaming={false}
            renameDraft="   "
            onRenameDraftChange={onRenameDraftChange}
            onStartRename={() => undefined}
            onCommitRename={onCommitRename}
            onCancelRename={onCancelRename}
            onDelete={() => undefined}
          />
        </div>
      </LocaleProvider>,
    );

    const input = screen.getByTestId("passkey-rename-input");
    fireEvent.change(input, { target: { value: "Work YubiKey" } });
    expect(onRenameDraftChange).toHaveBeenCalledWith("Work YubiKey");

    expect(
      screen.getByTestId("passkey-rename-save").hasAttribute("disabled"),
    ).toBe(true);

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommitRename).toHaveBeenCalledWith(passkey);

    onParentKeyDown.mockClear();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCancelRename).toHaveBeenCalledTimes(1);
    expect(onParentKeyDown).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("passkey-rename-cancel"));
    expect(onCancelRename).toHaveBeenCalledTimes(2);

    rerender(
      <LocaleProvider>
        <PasskeyRow
          passkey={passkey}
          editing={true}
          deleting={false}
          renaming={true}
          renameDraft="Work YubiKey"
          onRenameDraftChange={onRenameDraftChange}
          onStartRename={() => undefined}
          onCommitRename={onCommitRename}
          onCancelRename={onCancelRename}
          onDelete={() => undefined}
        />
      </LocaleProvider>,
    );

    const saveBtn = screen.getByTestId("passkey-rename-save");
    expect(saveBtn.getAttribute("aria-busy")).toBe("true");
    expect(saveBtn.hasAttribute("disabled")).toBe(true);
    expect(saveBtn.querySelector(".animate-spin")).not.toBeNull();
    expect(typeof PasskeySettingsPanel).toBe("function");
  });
});

function makeWebhook(overrides: Partial<WebhookDto> = {}): WebhookDto {
  return {
    id: "wh-1",
    name: "Ops Hook",
    url: "https://hooks.example/ops",
    enabled: true,
    template: '{"text":"{{body}}"}',
    headerNames: ["Authorization"],
    createdAt: "2026-12-30T08:00:00.000Z",
    updatedAt: "2026-12-30T08:00:00.000Z",
    ...overrides,
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeSubmitEvent(): FormEvent<HTMLFormElement> {
  return {
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("Ticket 04 v24 Slice 2: useWebhookFormState & useNotificationWebhooks", () => {
  it("manages webhook draft editing, clearHeaders reset, cancel, and matching delete reset", () => {
    const onResetNotice = vi.fn();
    const webhook = makeWebhook();
    const { result } = renderHook(() => useWebhookFormState({ onResetNotice }));

    act(() => {
      result.current.beginEditWebhook(webhook);
    });
    expect(result.current.editingId).toBe("wh-1");
    expect(result.current.name).toBe("Ops Hook");
    expect(result.current.url).toBe("https://hooks.example/ops");
    expect(result.current.template).toBe('{"text":"{{body}}"}');
    expect(result.current.headersText).toBe("");
    expect(result.current.editingHeaderNames).toEqual(["Authorization"]);
    expect(result.current.clearHeaders).toBe(false);
    expect(onResetNotice).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.setClearHeaders(true);
    });
    expect(result.current.clearHeaders).toBe(true);

    act(() => {
      result.current.setHeadersText("X-Token: abc");
    });
    expect(result.current.clearHeaders).toBe(false);
    expect(result.current.webhookForm.headersText).toBe("X-Token: abc");

    act(() => {
      result.current.clearEditingIfMatches("other-id");
    });
    expect(result.current.editingId).toBe("wh-1");

    act(() => {
      result.current.clearEditingIfMatches("wh-1");
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.name).toBe("");
    expect(result.current.headersText).toBe("");
    expect(result.current.editingHeaderNames).toEqual([]);

    act(() => {
      result.current.beginEditWebhook(webhook);
    });
    act(() => {
      result.current.cancelEditWebhook();
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.name).toBe("");
    expect(onResetNotice).toHaveBeenCalledTimes(3);
  });

  it("validates, creates, preserves/clears headers on update, toggles, tests, and deletes webhooks", async () => {
    setTestLocale("en");
    const hookA = makeWebhook();
    let storedHooks: WebhookDto[] = [hookA];
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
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
          return makeJsonResponse({ webhooks: storedHooks });
        }
        if (url === "/api/notifications/webhooks" && method === "POST") {
          const created = makeWebhook({
            id: "wh-2",
            name: "Created Hook",
            url: "https://hooks.example/created",
            headerNames: [],
          });
          storedHooks = [...storedHooks, created];
          return makeJsonResponse({ webhook: created }, 201);
        }
        if (url === "/api/notifications/webhooks/wh-1" && method === "PUT") {
          const patch = body as Partial<WebhookDto>;
          const updated = makeWebhook({ ...hookA, ...patch });
          storedHooks = storedHooks.map((item) =>
            item.id === "wh-1" ? updated : item,
          );
          return makeJsonResponse({ webhook: updated });
        }
        if (url === "/api/notifications/webhooks/wh-1/test" && method === "POST") {
          return testOk
            ? makeJsonResponse({ ok: true, statusCode: 202 })
            : makeJsonResponse({ ok: false, error: "Something went wrong" });
        }
        if (url === "/api/notifications/webhooks/wh-1" && method === "DELETE") {
          storedHooks = storedHooks.filter((item) => item.id !== "wh-1");
          return makeJsonResponse(null, 204);
        }
        return makeJsonResponse({ error: { message: "Unexpected request" } }, 500);
      }),
    );

    const setBusy = vi.fn<(busy: string | null) => void>();
    const setNotice = vi.fn<(notice: NotificationNotice | null) => void>();
    const onLogsChanged = vi.fn();

    const { result } = renderHook(
      () => useNotificationWebhooks({ setBusy, setNotice, onLogsChanged }),
      { wrapper: LocaleProvider },
    );

    // Validation failure sends no network request.
    await act(async () => {
      await result.current.handleSubmitWebhook(fakeSubmitEvent());
    });
    expect(requests).toHaveLength(0);
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "Webhook name and URL are required.",
    });

    // Create webhook.
    act(() => {
      result.current.setName("Created Hook");
      result.current.setUrl("https://hooks.example/created");
    });
    await act(async () => {
      await result.current.handleSubmitWebhook(fakeSubmitEvent());
    });
    expect(result.current.webhooks.map((item) => item.id)).toEqual([
      "wh-1",
      "wh-2",
    ]);
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: "Webhook created. Auth headers are encrypted in the Vault.",
    });

    // Edit with blank headers preserves Vault headers (omits headers field).
    act(() => {
      result.current.beginEditWebhook(hookA);
      result.current.setName("Ops Renamed");
    });
    await act(async () => {
      await result.current.handleSubmitWebhook(fakeSubmitEvent());
    });
    const preserveReq = requests.find(
      (req) => req.url === "/api/notifications/webhooks/wh-1" && req.method === "PUT",
    );
    expect(preserveReq?.body).not.toHaveProperty("headers");
    expect(result.current.editingId).toBeNull();

    // Edit with clearHeaders sends explicit null.
    act(() => {
      result.current.beginEditWebhook(hookA);
      result.current.setClearHeaders(true);
    });
    await act(async () => {
      await result.current.handleSubmitWebhook(fakeSubmitEvent());
    });
    const putRequests = requests.filter(
      (req) => req.url === "/api/notifications/webhooks/wh-1" && req.method === "PUT",
    );
    expect(putRequests[1]?.body).toMatchObject({ headers: null });

    // Toggle enabled state.
    await act(async () => {
      await result.current.handleToggleWebhook(hookA);
    });
    expect(putRequests.length).toBe(2);
    expect(
      requests.filter(
        (req) => req.url === "/api/notifications/webhooks/wh-1" && req.method === "PUT",
      )[2]?.body,
    ).toEqual({ enabled: false });

    // Test failure + success branches (LocaleProvider started in en).
    await act(async () => {
      await result.current.handleTestWebhook(hookA);
    });
    expect(onLogsChanged).toHaveBeenCalledTimes(1);
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "Test webhook failed: Something went wrong",
    });

    testOk = true;
    await act(async () => {
      await result.current.handleTestWebhook(hookA);
    });
    expect(onLogsChanged).toHaveBeenCalledTimes(2);
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: "Test notification delivered to Ops Hook (HTTP 202).",
    });

    // Deleting the currently edited webhook exits edit mode cleanly.
    act(() => {
      result.current.beginEditWebhook(hookA);
    });
    expect(result.current.editingId).toBe("wh-1");
    await act(async () => {
      await result.current.handleDeleteWebhook(hookA);
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.name).toBe("");
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "ok",
      text: "Webhook Ops Hook removed.",
    });
  });

  it("localizes caught mutation errors, guards busyRef concurrency, and ignores late responses after unmount", async () => {
    setTestLocale("zh-CN");
    const pendingDelete = createDeferred<Response>();
    const pendingReload = createDeferred<Response>();
    let fetchCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        fetchCalls += 1;
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/notifications/webhooks/wh-1" && method === "DELETE") {
          if (fetchCalls === 1) {
            return makeJsonResponse(
              { error: { message: "Something went wrong" } },
              500,
            );
          }
          return pendingDelete.promise;
        }
        if (url === "/api/notifications/webhooks" && method === "GET") {
          return pendingReload.promise;
        }
        return makeJsonResponse({ webhooks: [] });
      }),
    );

    const busyRef = { current: null as string | null };
    const setBusy = vi.fn<(busy: string | null) => void>();
    const setNotice = vi.fn<(notice: NotificationNotice | null) => void>();
    const { result, unmount } = renderHook(() =>
      useNotificationWebhooks({
        busyRef,
        setBusy,
        setNotice,
        onLogsChanged: () => undefined,
      }),
    );

    await act(async () => {
      await result.current.handleDeleteWebhook(makeWebhook());
    });
    expect(setNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "出现了一些问题",
    });

    // Concurrency guard blocks overlapping mutations.
    const firstDelete = result.current.handleDeleteWebhook(makeWebhook());
    const secondDelete = result.current.handleToggleWebhook(makeWebhook());
    expect(fetchCalls).toBe(2);
    await secondDelete;
    pendingDelete.resolve(makeJsonResponse(null, 204));
    await Promise.resolve();
    await Promise.resolve();

    // Unmount before late reload resolves: no late state update or notice.
    const noticeCountBefore = setNotice.mock.calls.length;
    unmount();
    pendingReload.resolve(makeJsonResponse({ webhooks: [makeWebhook()] }));
    await firstDelete;
    expect(setNotice.mock.calls.length).toBe(noticeCountBefore);
    expect(busyRef.current).toBeNull();
  });
});

describe("Ticket 04 v24 Slice 3: DocumentEditorHeader, Actions & Overlays", () => {
  it("builds document editor menu items respecting showSource, copied, dirty, and canDelete", () => {
    const baseItems = buildDocumentEditorMenuItems({
      showSource: false,
      copied: false,
      dirty: false,
      canDelete: false,
      t: en,
    });
    expect(baseItems.map((item) => item.id)).toEqual([
      "source",
      "copy",
      "download",
      "pdf",
      "print",
      "save",
      "revert",
      "delete",
    ]);
    expect(baseItems.find((item) => item.id === "source")?.label).toBe(
      "View source",
    );
    expect(baseItems.find((item) => item.id === "copy")?.label).toBe("Copy");
    expect(baseItems.find((item) => item.id === "revert")?.disabled).toBe(true);
    expect(baseItems.find((item) => item.id === "delete")?.disabled).toBe(true);
    expect(baseItems.find((item) => item.id === "delete")?.danger).toBe(true);

    const activeItems = buildDocumentEditorMenuItems({
      showSource: true,
      copied: true,
      dirty: true,
      canDelete: true,
      t: en,
    });
    expect(activeItems.find((item) => item.id === "source")?.label).toBe(
      "Hide source",
    );
    expect(activeItems.find((item) => item.id === "copy")?.label).toBe("Copied");
    expect(activeItems.find((item) => item.id === "revert")?.disabled).toBe(
      false,
    );
    expect(activeItems.find((item) => item.id === "delete")?.disabled).toBe(
      false,
    );
  });

  it("renders DocumentEditorHeader with exactly 3 grid children, status states, outline/menu overlays, and selection discuss", () => {
    setTestLocale("en");
    const onBack = vi.fn();
    const onToggleSideChat = vi.fn();
    const onCommand = vi.fn();
    const onOutlinePositionChange = vi.fn();
    const onMenuPositionChange = vi.fn();
    const onSave = vi.fn();
    const onSelectOutlineHeading = vi.fn();
    const onMenuSelect = vi.fn();
    const onDiscussSelection = vi.fn();
    const onClearSelectionQuote = vi.fn();
    const heading = { id: "intro", level: 1 as const, text: "Introduction", line: 1, occurrence: 0 };

    const { rerender } = render(
      <LocaleProvider>
        <DocumentEditorHeader
          title="SOUL.md"
          dirty={true}
          saving={false}
          readOnly={false}
          canDelete={true}
          sideChatOpen={false}
          showSource={false}
          copied={false}
          stats={{ words: 120, characters: 640, readingMinutes: 1 }}
          outline={[heading]}
          activeHeadingId="intro"
          outlinePosition={null}
          menuPosition={null}
          selectionQuote={null}
          onBack={onBack}
          onToggleSideChat={onToggleSideChat}
          onCommand={onCommand}
          onOutlinePositionChange={onOutlinePositionChange}
          onMenuPositionChange={onMenuPositionChange}
          onSave={onSave}
          onSelectOutlineHeading={onSelectOutlineHeading}
          onMenuSelect={onMenuSelect}
          onDiscussSelection={onDiscussSelection}
          onClearSelectionQuote={onClearSelectionQuote}
        />
      </LocaleProvider>,
    );

    const header = screen.getByTestId("document-editor-header");
    expect(header.children).toHaveLength(3);
    expect(screen.getByTestId("document-title").textContent).toBe("SOUL.md");
    expect(screen.getByTestId("document-word-stats").textContent).toBe(
      "120 words · 640 chars · 1 min read",
    );
    expect(screen.getByTestId("document-save-status").textContent).toBe(
      "Unsaved",
    );

    fireEvent.click(screen.getByTestId("document-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("document-toggle-side-chat"));
    expect(onToggleSideChat).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("document-save-button"));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("document-toolbar-bold"));
    expect(onCommand).toHaveBeenCalledWith("bold");

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    expect(onOutlinePositionChange).toHaveBeenCalledTimes(1);
    expect(onMenuPositionChange).toHaveBeenCalledWith(null);

    fireEvent.click(screen.getByTestId("document-more-menu"));
    expect(onMenuPositionChange).toHaveBeenCalledTimes(2);
    expect(onOutlinePositionChange).toHaveBeenCalledWith(null);

    rerender(
      <LocaleProvider>
        <DocumentEditorHeader
          title="SOUL.md"
          dirty={false}
          saving={true}
          readOnly={false}
          canDelete={false}
          sideChatOpen={true}
          showSource={true}
          copied={false}
          stats={{ words: 120, characters: 640, readingMinutes: 1 }}
          outline={[heading]}
          activeHeadingId="intro"
          outlinePosition={{ x: 100, y: 60 }}
          menuPosition={null}
          selectionQuote={{ text: "Selected passage", top: 200, left: 150 }}
          onBack={onBack}
          onToggleSideChat={onToggleSideChat}
          onCommand={onCommand}
          onOutlinePositionChange={onOutlinePositionChange}
          onMenuPositionChange={onMenuPositionChange}
          onSave={onSave}
          onSelectOutlineHeading={onSelectOutlineHeading}
          onMenuSelect={onMenuSelect}
          onDiscussSelection={onDiscussSelection}
          onClearSelectionQuote={onClearSelectionQuote}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("document-save-status").textContent).toBe(
      "Saving…",
    );
    expect(
      screen.getByTestId("document-save-button").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("document-save-button").hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByTestId("document-toolbar-bold").hasAttribute("disabled"),
    ).toBe(true);

    const outlineItem = screen.getByTestId("document-outline-item");
    fireEvent.click(outlineItem);
    expect(onSelectOutlineHeading).toHaveBeenCalledWith(heading);

    const discussBtn = screen.getByTestId("document-selection-discuss");
    fireEvent.click(discussBtn);
    expect(onClearSelectionQuote).toHaveBeenCalledTimes(1);
    expect(onDiscussSelection).toHaveBeenCalledWith("Selected passage");

    expect(typeof DocumentEditorActions).toBe("function");
    expect(typeof DocumentEditorOverlays).toBe("function");
  });
});

function makeSession(overrides: Partial<OwnerSessionDto> = {}): OwnerSessionDto {
  return {
    id: "sess-1",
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

describe("Ticket 04 v24 Slice 4: DevicesPanel, SessionRow & WalletPanel", () => {
  it("preserves exact re-export identity across devices-wallet-panels.tsx", () => {
    expect(DevicesPanel).toBe(DirectDevicesPanel);
    expect(deviceLabel).toBe(DirectDeviceLabel);
    expect(formatSessionTime).toBe(DirectFormatSessionTime);
    expect(shortBrowserLabel).toBe(DirectShortBrowserLabel);
    expect(WalletPanel).toBe(DirectWalletPanel);
    expect(formatUsd).toBe(DirectFormatUsd);
    expect(clampUsagePercent).toBe(DirectClampUsagePercent);
  });

  it("renders SessionRow with current badge, revoke callback, busy spinner, and disabled state", () => {
    setTestLocale("en");
    const currentSession = makeSession();
    const otherSession = makeSession({
      id: "sess-2",
      current: false,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0",
    });
    const onRevoke = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <SessionRow
          session={currentSession}
          revoking={false}
          disabled={false}
          onRevoke={onRevoke}
        />
      </LocaleProvider>,
    );

    const row = screen.getByTestId("session-row");
    expect(row.getAttribute("data-current")).toBe("true");
    expect(row.textContent).toContain("Chrome · macOS");
    expect(row.textContent).toContain("Current device");

    fireEvent.click(screen.getByTestId("session-revoke"));
    expect(onRevoke).toHaveBeenCalledWith(currentSession);

    rerender(
      <LocaleProvider>
        <SessionRow
          session={otherSession}
          revoking={true}
          disabled={true}
          onRevoke={onRevoke}
        />
      </LocaleProvider>,
    );

    const otherRow = screen.getByTestId("session-row");
    expect(otherRow.getAttribute("data-current")).toBe("false");
    expect(otherRow.textContent).toContain("Firefox · Linux");
    expect(otherRow.textContent).not.toContain("Current device");
    const btn = screen.getByTestId("session-revoke");
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.hasAttribute("disabled")).toBe(true);
    expect(btn.querySelector(".animate-spin")).not.toBeNull();
    expect(btn.textContent).toContain("Revoking…");
  });

  it("loads sessions, handles bulk revocation, and shows empty state in DevicesPanel", async () => {
    setTestLocale("en");
    const current = makeSession();
    const other = makeSession({
      id: "sess-2",
      current: false,
      userAgent: "Mozilla/5.0 (Windows NT 10.0) Edg/130.0",
    });
    let mode: "multi" | "empty" = "multi";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/sessions" && method === "GET") {
          return makeJsonResponse({
            sessions: mode === "empty" ? [] : [current, other],
          });
        }
        if (url === "/api/auth/sessions" && method === "DELETE") {
          return makeJsonResponse({ revoked: 1 });
        }
        return makeJsonResponse({ error: { message: "Unexpected" } }, 500);
      }),
    );

    const { unmount } = render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("sessions-loading")).toBeTruthy();

    const revokeOthersBtn = await screen.findByTestId("sessions-revoke-others");
    expect(screen.getAllByTestId("session-row")).toHaveLength(2);
    fireEvent.click(revokeOthersBtn);

    const notice = await screen.findByTestId("sessions-notice");
    expect(notice.textContent).toContain("Signed out 1 other device.");
    expect(screen.getAllByTestId("session-row")).toHaveLength(1);
    expect(screen.queryByTestId("sessions-revoke-others")).toBeNull();
    unmount();

    mode = "empty";
    render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );
    expect(await screen.findByTestId("sessions-empty")).toBeTruthy();
  });

  it("renders WalletPanel within-budget, exceeded, error notice, and usage shortcut", async () => {
    setTestLocale("en");
    const onOpenUsage = vi.fn();
    let mode: "ok" | "exceeded" | "error" = "ok";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/usage/overview") {
          if (mode === "error") {
            return makeJsonResponse(
              { error: { message: "Something went wrong" } },
              500,
            );
          }
          return makeJsonResponse(makeUsageOverview(mode === "exceeded"));
        }
        return makeJsonResponse({}, 404);
      }),
    );

    const { unmount } = render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    const spend = await screen.findByTestId("wallet-month-spend");
    expect(spend.textContent).toContain("$12.5000 / $100.0000");
    expect(spend.textContent).toContain("Within budget");
    expect(spend.textContent).toContain("$0.002500");
    expect(
      screen.getByTestId("settings-wallet-panel").textContent,
    ).toContain("42");

    fireEvent.click(screen.getByTestId("wallet-open-usage"));
    expect(onOpenUsage).toHaveBeenCalledTimes(1);
    unmount();

    mode = "exceeded";
    const exceededRender = render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    const exceededSpend = await screen.findByTestId("wallet-month-spend");
    expect(exceededSpend.textContent).toContain("Budget exceeded");
    exceededRender.unmount();

    mode = "error";
    render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("wallet-loading").getAttribute("aria-busy")).toBe(
      "true",
    );
    const errorNotice = await screen.findByTestId("wallet-notice");
    expect(errorNotice.textContent).toContain("Something went wrong");
    expect(screen.queryByTestId("wallet-loading")).toBeNull();
    expect(screen.getByTestId("wallet-unavailable").textContent).toContain(
      "Unable to load usage overview.",
    );
  });
});
