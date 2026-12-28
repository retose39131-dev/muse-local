import { useState, type FormEvent } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebhookDto } from "@muse/shared";
import {
  WebhookSectionCard,
  type WebhookActionsModel,
  type WebhookFormModel,
} from "../src/components/notifications/webhook-section-card";
import { useNotificationWebhooks } from "../src/hooks/use-notification-webhooks";
import { LocaleProvider } from "../src/lib/i18n";

const HOOK_A: WebhookDto = {
  id: "wh-1",
  name: "Bark phone",
  url: "https://hooks.example/bark",
  enabled: true,
  template: '{"title":"{{title}}"}',
  headerNames: ["Authorization", "X-Trace"],
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function ControlledHarness({
  webhooks = [HOOK_A],
  busy = null,
  initialEditingId = null,
  initialHeaderNames = [],
  onSubmit = vi.fn(),
}: {
  webhooks?: WebhookDto[];
  busy?: string | null;
  initialEditingId?: string | null;
  initialHeaderNames?: string[];
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(initialEditingId);
  const [editingHeaderNames, setEditingHeaderNames] =
    useState<string[]>(initialHeaderNames);
  const [name, setName] = useState(initialEditingId ? HOOK_A.name : "");
  const [url, setUrl] = useState(initialEditingId ? HOOK_A.url : "");
  const [template, setTemplate] = useState(
    initialEditingId ? (HOOK_A.template ?? "") : "",
  );
  const [headersText, setHeadersTextState] = useState("");
  const [clearHeaders, setClearHeaders] = useState(false);

  const form: WebhookFormModel = {
    editingId,
    editingHeaderNames,
    name,
    onNameChange: setName,
    url,
    onUrlChange: setUrl,
    template,
    onTemplateChange: setTemplate,
    headersText,
    onHeadersTextChange: (value) => {
      setHeadersTextState(value);
      if (value.trim().length > 0) setClearHeaders(false);
    },
    clearHeaders,
    onClearHeadersChange: setClearHeaders,
  };

  const actions: WebhookActionsModel = {
    onSubmit,
    onEdit: (webhook) => {
      setEditingId(webhook.id);
      setEditingHeaderNames(webhook.headerNames);
      setName(webhook.name);
      setUrl(webhook.url);
      setTemplate(webhook.template ?? "");
      setHeadersTextState("");
      setClearHeaders(false);
    },
    onCancelEdit: () => {
      setEditingId(null);
      setEditingHeaderNames([]);
      setName("");
      setUrl("");
      setTemplate("");
      setHeadersTextState("");
      setClearHeaders(false);
    },
    onToggle: () => undefined,
    onTest: () => undefined,
    onDelete: () => undefined,
  };

  return (
    <WebhookSectionCard
      webhooks={webhooks}
      busy={busy}
      form={form}
      actions={actions}
    />
  );
}

function LiveHookHarness({
  onLoaded,
}: {
  onLoaded?: (count: number) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );
  const state = useNotificationWebhooks({
    setBusy,
    setNotice,
    onLogsChanged: () => undefined,
  });

  return (
    <div>
      <button
        type="button"
        data-testid="trigger-load"
        onClick={() =>
          void state.reloadWebhooks().then(() => {
            onLoaded?.(state.webhooks.length);
          })
        }
      >
        Load
      </button>
      {notice ? <div data-testid="notice">{notice.text}</div> : null}
      <WebhookSectionCard
        webhooks={state.webhooks}
        busy={busy}
        form={state.webhookForm}
        actions={state.webhookActions}
      />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 v15 WebhookSectionCard edit and Vault header controls", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  it("enters edit mode, toggles clear checkbox, disables it on replacement input, and cancels cleanly", async () => {
    render(
      <LocaleProvider>
        <ControlledHarness />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("webhook-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    expect(screen.queryByTestId("webhook-clear-headers")).toBeNull();
    expect(screen.queryByTestId("webhook-edit-cancel")).toBeNull();

    fireEvent.click(screen.getByTestId("webhook-edit"));

    await waitFor(() => {
      expect(form.getAttribute("data-editing")).toBe("true");
      expect((screen.getByTestId("webhook-name-input") as HTMLInputElement).value).toBe(
        "Bark phone",
      );
      expect((screen.getByTestId("webhook-url-input") as HTMLInputElement).value).toBe(
        "https://hooks.example/bark",
      );
      expect(
        (screen.getByTestId("webhook-template-input") as HTMLTextAreaElement).value,
      ).toBe('{"title":"{{title}}"}');
      expect(
        (screen.getByTestId("webhook-headers-input") as HTMLTextAreaElement).value,
      ).toBe("");
    });

    expect(
      await screen.findByText(
        "Saved Vault headers: Authorization, X-Trace — leave blank to keep them.",
      ),
    ).toBeTruthy();

    const checkbox = screen.getByTestId("webhook-clear-headers");
    expect(checkbox.tagName).toBe("BUTTON");
    expect(checkbox.getAttribute("role")).toBe("checkbox");
    expect(checkbox.id).toBe("webhook-clear-headers");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(checkbox.hasAttribute("disabled")).toBe(false);

    const clearLabel = screen.getByText("Clear saved auth headers");
    expect(clearLabel.closest("label")?.getAttribute("for")).toBe(
      "webhook-clear-headers",
    );
    expect(clearLabel.className).toContain("cursor-pointer");

    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(checkbox.getAttribute("aria-checked")).toBe("true"),
    );

    fireEvent.change(screen.getByTestId("webhook-headers-input"), {
      target: { value: "X-New: token" },
    });
    await waitFor(() => {
      expect(checkbox.getAttribute("aria-checked")).toBe("false");
      expect(checkbox.hasAttribute("disabled")).toBe(true);
      expect(clearLabel.className).toContain("cursor-not-allowed");
      expect(clearLabel.className).toContain("opacity-60");
    });

    fireEvent.click(screen.getByTestId("webhook-edit-cancel"));
    await waitFor(() => {
      expect(form.getAttribute("data-editing")).toBe("false");
      expect(screen.queryByTestId("webhook-clear-headers")).toBeNull();
      expect(screen.queryByTestId("webhook-edit-cancel")).toBeNull();
    });
  });

  it("sets aria-busy and renders inline Spinner while creating or updating", () => {
    const { rerender } = render(
      <LocaleProvider>
        <ControlledHarness busy="create-webhook" />
      </LocaleProvider>,
    );
    const form = screen.getByTestId("webhook-form");
    expect(form.getAttribute("aria-busy")).toBe("true");
    const submit = screen.getByTestId("webhook-submit");
    expect(submit.hasAttribute("disabled")).toBe(true);
    const createSpinner = submit.querySelector('svg[data-icon="inline-start"]');
    expect(createSpinner).toBeTruthy();
    expect(createSpinner?.getAttribute("class") ?? "").toContain("animate-spin");

    rerender(
      <LocaleProvider>
        <ControlledHarness
          key="edit"
          busy="update-webhook"
          initialEditingId="wh-1"
          initialHeaderNames={["Authorization"]}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("webhook-form").getAttribute("aria-busy")).toBe(
      "true",
    );
    const updateSubmit = screen.getByTestId("webhook-submit");
    expect(updateSubmit.hasAttribute("disabled")).toBe(true);
    const updateSpinner = updateSubmit.querySelector(
      'svg[data-icon="inline-start"]',
    );
    expect(updateSpinner).toBeTruthy();
    expect(updateSpinner?.getAttribute("class") ?? "").toContain("animate-spin");

    rerender(
      <LocaleProvider>
        <ControlledHarness
          key="edit"
          busy={null}
          initialEditingId="wh-1"
          initialHeaderNames={["Authorization"]}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("webhook-form").getAttribute("aria-busy")).toBe(
      "false",
    );
    expect(
      within(screen.getByTestId("webhook-submit")).queryByText("Save changes"),
    ).toBeTruthy();
  });

  it("runs preserve, clear, delete-active reset, and unmount-safe PUT against stubbed fetch", async () => {
    const putBodies: Array<Record<string, unknown>> = [];
    const deleteCalls: string[] = [];
    let webhooks: WebhookDto[] = [HOOK_A];
    const pendingPut = deferred<Response>();
    let holdNextPut = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/notifications/webhooks" && method === "GET") {
          return jsonResponse({ webhooks });
        }
        if (url.startsWith("/api/notifications/webhooks/") && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<
            string,
            unknown
          >;
          putBodies.push(body);
          if (holdNextPut) return pendingPut.promise;
          webhooks = webhooks.map((item) =>
            item.id === "wh-1"
              ? {
                  ...item,
                  name: (body.name as string | undefined) ?? item.name,
                  headerNames:
                    body.headers === null
                      ? []
                      : body.headers
                        ? Object.keys(body.headers as Record<string, string>)
                        : item.headerNames,
                }
              : item,
          );
          return jsonResponse({ webhook: webhooks[0] });
        }
        if (url.startsWith("/api/notifications/webhooks/") && method === "DELETE") {
          deleteCalls.push(url);
          webhooks = [];
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { unmount } = render(
      <LocaleProvider>
        <LiveHookHarness />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("trigger-load"));
    await screen.findByTestId("webhook-card");

    // Preserve Vault headers when renaming with blank headersText
    fireEvent.click(screen.getByTestId("webhook-edit"));
    fireEvent.change(screen.getByTestId("webhook-name-input"), {
      target: { value: "Bark renamed" },
    });
    fireEvent.submit(screen.getByTestId("webhook-form"));
    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect(putBodies[0]).toEqual({
      name: "Bark renamed",
      url: "https://hooks.example/bark",
      template: '{"title":"{{title}}"}',
    });
    expect(putBodies[0]).not.toHaveProperty("headers");
    await waitFor(() => {
      expect(screen.getByTestId("webhook-form").getAttribute("data-editing")).toBe(
        "false",
      );
      expect(screen.getByTestId("webhook-edit").hasAttribute("disabled")).toBe(
        false,
      );
    });

    // Clear Vault headers via explicit checkbox
    fireEvent.click(screen.getByTestId("webhook-edit"));
    fireEvent.click(await screen.findByTestId("webhook-clear-headers"));
    fireEvent.submit(screen.getByTestId("webhook-form"));
    await waitFor(() => expect(putBodies).toHaveLength(2));
    expect(putBodies[1]).toMatchObject({ headers: null });
    await waitFor(() => {
      expect(screen.getByTestId("webhook-form").getAttribute("data-editing")).toBe(
        "false",
      );
      expect(screen.getByTestId("webhook-edit").hasAttribute("disabled")).toBe(
        false,
      );
    });

    // Pending PUT completed after unmount does not throw
    fireEvent.click(screen.getByTestId("webhook-edit"));
    holdNextPut = true;
    fireEvent.submit(screen.getByTestId("webhook-form"));
    await waitFor(() => expect(putBodies).toHaveLength(3));
    unmount();
    pendingPut.resolve(jsonResponse({ webhook: webhooks[0] }));
    await Promise.resolve();

    // Separate render: deleting the active edit target resets the form
    webhooks = [HOOK_A];
    holdNextPut = false;
    render(
      <LocaleProvider>
        <LiveHookHarness />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("trigger-load"));
    await screen.findByTestId("webhook-card");
    fireEvent.click(screen.getByTestId("webhook-edit"));
    expect(screen.getByTestId("webhook-form").getAttribute("data-editing")).toBe(
      "true",
    );
    fireEvent.click(screen.getByTestId("webhook-delete"));
    await waitFor(() => expect(deleteCalls).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId("webhook-form").getAttribute("data-editing")).toBe(
        "false",
      ),
    );
    expect((screen.getByTestId("webhook-name-input") as HTMLInputElement).value).toBe(
      "",
    );
  });

  it("renders saved Vault header notice and clear label in zh-CN", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <ControlledHarness
          initialEditingId="wh-1"
          initialHeaderNames={["Authorization"]}
        />
      </LocaleProvider>,
    );

    expect(
      await screen.findByText(
        "已保存的凭证库请求头：Authorization —— 留空将保留它们。",
      ),
    ).toBeTruthy();
    expect(screen.getByText("清除已保存的认证请求头")).toBeTruthy();
  });
});
