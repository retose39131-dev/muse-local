import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebhookDto } from "@muse/shared";
import { useNotificationWebhooks } from "../src/hooks/use-notification-webhooks";
import { LocaleProvider, translateText, type Translate } from "../src/lib/i18n";
import { parseMcpHeadersInput } from "../src/lib/mcp-connector-draft";
import { parseHeadersInput as parseProviderHeadersInput } from "../src/lib/model-providers-draft";
import { parseVaultHeadersInput } from "../src/lib/vault-headers";
import { parseHeadersInput as parseWebPushHeadersInput } from "../src/lib/web-push-client";
import {
  buildWebhookCreateRequest,
  buildWebhookUpdateRequest,
  validateWebhookDraft,
  type WebhookDraftInput,
} from "../src/lib/webhook-draft";

const en: Translate = (key, vars) => translateText("en", key, vars);
const zh: Translate = (key, vars) => translateText("zh-CN", key, vars);

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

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

const HOOK_B: WebhookDto = {
  ...HOOK_A,
  id: "wh-2",
  name: "ntfy alerts",
  url: "https://hooks.example/ntfy",
  template: null,
  headerNames: [],
};

const BASE_DRAFT: WebhookDraftInput = {
  editingId: "wh-1",
  name: "Bark phone",
  url: "https://hooks.example/bark",
  template: '{"title":"{{title}}"}',
  headersText: "",
  clearHeaders: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 01 v15 shared Vault header parser", () => {
  it("parses JSON objects and header lines while rejecting malformed input across all re-exports", () => {
    const parsers = [
      parseVaultHeadersInput,
      parseProviderHeadersInput,
      parseMcpHeadersInput,
      parseWebPushHeadersInput,
    ];
    for (const parse of parsers) {
      expect(parse("   ", en)).toEqual({});
      expect(
        parse('{"Authorization":"Bearer json-token","X-Trace":"1"}', en),
      ).toEqual({
        Authorization: "Bearer json-token",
        "X-Trace": "1",
      });
      expect(
        parse(
          "Authorization: Bearer abc\n\nX-Url: https://a:b/c",
          en,
        ),
      ).toEqual({
        Authorization: "Bearer abc",
        "X-Url": "https://a:b/c",
      });
      expect(() => parse("MissingColon", en)).toThrow(
        "Each header line must use Name: Value format",
      );
      expect(() => parse(": empty-key", zh)).toThrow(
        "每行请求头必须使用 名称: 值 格式",
      );
      expect(() => parse('["not", "an", "object"]', en)).toThrow(
        "Headers JSON must be an object",
      );
      expect(() => parse('{"X-Count": 3}', en)).toThrow(
        "Header X-Count must be a string",
      );
      expect(() => parse('{"   ": "blank-key"}', en)).toThrow(
        "Each header line must use Name: Value format",
      );
    }
    expect(parseProviderHeadersInput).toBe(parseVaultHeadersInput);
    expect(parseMcpHeadersInput).toBe(parseVaultHeadersInput);
    expect(parseWebPushHeadersInput).toBe(parseVaultHeadersInput);
  });
});

describe("Ticket 01 v15 webhook draft validation and tri-state request builders", () => {
  it("requires non-empty name and URL and rejects non-http(s) URLs", () => {
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, name: "  " }, en),
    ).toEqual({
      ok: false,
      errorText: "Webhook name and URL are required.",
    });
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, url: "  " }, zh),
    ).toEqual({
      ok: false,
      errorText: "Webhook 名称和 URL 必填。",
    });
    for (const badUrl of [
      "not-a-url",
      "ftp://example.com/hook",
      "javascript:alert(1)",
    ]) {
      expect(
        validateWebhookDraft({ ...BASE_DRAFT, url: badUrl }, en),
      ).toEqual({
        ok: false,
        errorText: "Webhook URL must use http or https",
      });
    }
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, url: "ftp://example.com/hook" }, zh),
    ).toEqual({
      ok: false,
      errorText: "Webhook URL 必须使用 http 或 https",
    });

    const httpOk = validateWebhookDraft(
      { ...BASE_DRAFT, url: "http://127.0.0.1:8787/hook" },
      en,
    );
    expect(httpOk.ok).toBe(true);
    const httpsOk = validateWebhookDraft(
      { ...BASE_DRAFT, url: "https://hooks.example/hook" },
      en,
    );
    expect(httpsOk.ok).toBe(true);
  });

  it("rejects malformed header lines and empty JSON objects", () => {
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, headersText: "MissingColon" }, en),
    ).toEqual({
      ok: false,
      errorText: "Each header line must use Name: Value format",
    });
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, headersText: ": empty" }, en),
    ).toEqual({
      ok: false,
      errorText: "Each header line must use Name: Value format",
    });
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, headersText: "{}" }, en),
    ).toEqual({
      ok: false,
      errorText: "Enter at least one header or use Clear saved auth headers.",
    });
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, headersText: "  {  }  " }, zh),
    ).toEqual({
      ok: false,
      errorText: "请至少填写一个请求头，或勾选清除已保存的认证请求头。",
    });
    expect(
      validateWebhookDraft({ ...BASE_DRAFT, headersText: "Authorization:   " }, en),
    ).toEqual({
      ok: false,
      errorText: "Header Authorization value cannot be empty.",
    });
    expect(
      validateWebhookDraft(
        { ...BASE_DRAFT, headersText: '{"Authorization": ""}' },
        zh,
      ),
    ).toEqual({
      ok: false,
      errorText: "请求头 Authorization 的值不能为空。",
    });
  });

  it("omits empty headers on create and applies tri-state header semantics on update", () => {
    const createEmpty = validateWebhookDraft(
      { ...BASE_DRAFT, editingId: null, template: "   ", headersText: "" },
      en,
    );
    expect(createEmpty.ok).toBe(true);
    if (!createEmpty.ok) return;
    const createReqEmpty = buildWebhookCreateRequest(createEmpty);
    expect(createReqEmpty).toEqual({
      name: "Bark phone",
      url: "https://hooks.example/bark",
      template: null,
    });
    expect(createReqEmpty).not.toHaveProperty("headers");

    const createWithHeaders = validateWebhookDraft(
      {
        ...BASE_DRAFT,
        editingId: null,
        headersText: "Authorization: Bearer secret",
      },
      en,
    );
    expect(createWithHeaders.ok).toBe(true);
    if (!createWithHeaders.ok) return;
    expect(buildWebhookCreateRequest(createWithHeaders)).toEqual({
      name: "Bark phone",
      url: "https://hooks.example/bark",
      template: '{"title":"{{title}}"}',
      headers: { Authorization: "Bearer secret" },
    });

    const preserve = validateWebhookDraft(
      { ...BASE_DRAFT, template: "  ", clearHeaders: false },
      en,
    );
    expect(preserve.ok).toBe(true);
    if (!preserve.ok) return;
    const preserveReq = buildWebhookUpdateRequest(preserve);
    expect(preserveReq).toEqual({
      name: "Bark phone",
      url: "https://hooks.example/bark",
      template: null,
    });
    expect(preserveReq).not.toHaveProperty("headers");

    const clear = validateWebhookDraft(
      { ...BASE_DRAFT, template: "  custom  ", clearHeaders: true },
      en,
    );
    expect(clear.ok).toBe(true);
    if (!clear.ok) return;
    expect(buildWebhookUpdateRequest(clear)).toEqual({
      name: "Bark phone",
      url: "https://hooks.example/bark",
      template: "custom",
      headers: null,
    });

    const replace = validateWebhookDraft(
      {
        ...BASE_DRAFT,
        headersText: "X-New: replacement",
        clearHeaders: true,
      },
      en,
    );
    expect(replace.ok).toBe(true);
    if (!replace.ok) return;
    expect(buildWebhookUpdateRequest(replace)).toEqual({
      name: "Bark phone",
      url: "https://hooks.example/bark",
      template: '{"title":"{{title}}"}',
      headers: { "X-New": "replacement" },
    });
  });
});

describe("Ticket 01 v15 useNotificationWebhooks lifecycle and guards", () => {
  it("supports edit, preserve, clear, replace, delete reset, and synchronous busy guard", async () => {
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
    const pendingCreate = deferred<Response>();
    let holdNextPost = false;
    let serverWebhooks: WebhookDto[] = [HOOK_A, HOOK_B];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        requests.push({ url, method, body });
        if (url === "/api/notifications/webhooks" && method === "GET") {
          return jsonResponse({ webhooks: serverWebhooks });
        }
        if (url === "/api/notifications/webhooks" && method === "POST") {
          if (holdNextPost) return pendingCreate.promise;
          return jsonResponse({ webhook: HOOK_B }, 201);
        }
        if (url.startsWith("/api/notifications/webhooks/") && method === "PUT") {
          const id = url.split("/").pop() ?? "";
          const target = serverWebhooks.find((item) => item.id === id) ?? HOOK_A;
          const updated: WebhookDto = {
            ...target,
            name: (body as { name?: string })?.name ?? target.name,
            headerNames:
              (body as { headers?: unknown })?.headers === null
                ? []
                : (body as { headers?: Record<string, string> })?.headers
                  ? Object.keys((body as { headers: Record<string, string> }).headers)
                  : target.headerNames,
          };
          serverWebhooks = serverWebhooks.map((item) =>
            item.id === id ? updated : item,
          );
          return jsonResponse({ webhook: updated });
        }
        if (url.startsWith("/api/notifications/webhooks/") && method === "DELETE") {
          const id = url.split("/").pop() ?? "";
          serverWebhooks = serverWebhooks.filter((item) => item.id !== id);
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const setBusy = vi.fn();
    const setNotice = vi.fn();
    const onLogsChanged = vi.fn();
    const { result } = renderHook(
      () => useNotificationWebhooks({ setBusy, setNotice, onLogsChanged }),
      { wrapper },
    );

    await act(async () => {
      await result.current.reloadWebhooks();
    });
    expect(result.current.webhooks).toHaveLength(2);

    // beginEditWebhook populates form and keeps headersText empty
    act(() => result.current.beginEditWebhook(HOOK_A));
    expect(result.current.editingId).toBe("wh-1");
    expect(result.current.name).toBe("Bark phone");
    expect(result.current.url).toBe("https://hooks.example/bark");
    expect(result.current.template).toBe('{"title":"{{title}}"}');
    expect(result.current.headersText).toBe("");
    expect(result.current.editingHeaderNames).toEqual([
      "Authorization",
      "X-Trace",
    ]);
    expect(result.current.clearHeaders).toBe(false);

    // Typing replacement headers resets clearHeaders
    act(() => result.current.setClearHeaders(true));
    expect(result.current.clearHeaders).toBe(true);
    act(() => result.current.setHeadersText("X-New: 1"));
    expect(result.current.clearHeaders).toBe(false);

    // Blank header submit preserves headers (omitted)
    act(() => {
      result.current.setHeadersText("");
      result.current.setName("Bark renamed");
    });
    await act(async () => {
      await result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    const preserveCall = requests.find((r) => r.method === "PUT");
    expect(preserveCall?.url).toBe("/api/notifications/webhooks/wh-1");
    expect(preserveCall?.body).toEqual({
      name: "Bark renamed",
      url: "https://hooks.example/bark",
      template: '{"title":"{{title}}"}',
    });
    expect(preserveCall?.body).not.toHaveProperty("headers");
    expect(result.current.editingId).toBeNull();

    // Clear checkbox submit sends headers: null
    act(() => {
      result.current.beginEditWebhook(HOOK_A);
      result.current.setClearHeaders(true);
    });
    await act(async () => {
      await result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    const clearCall = requests.filter((r) => r.method === "PUT")[1];
    expect(clearCall?.body).toMatchObject({ headers: null });

    // Replacement header submit sends parsed map
    act(() => {
      result.current.beginEditWebhook(HOOK_A);
      result.current.setHeadersText("X-New: 1");
    });
    await act(async () => {
      await result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    const replaceCall = requests.filter((r) => r.method === "PUT")[2];
    expect(replaceCall?.body).toMatchObject({ headers: { "X-New": "1" } });

    // Deleting the currently edited webhook resets edit mode and form
    act(() => result.current.beginEditWebhook(HOOK_B));
    expect(result.current.editingId).toBe("wh-2");
    await act(async () => {
      await result.current.handleDeleteWebhook(HOOK_B);
    });
    expect(result.current.editingId).toBeNull();
    expect(result.current.name).toBe("");
    expect(result.current.url).toBe("");

    // Synchronous busyRef prevents duplicate concurrent submissions
    holdNextPost = true;
    act(() => {
      result.current.setName("Concurrent Hook");
      result.current.setUrl("https://hooks.example/concurrent");
    });
    const postCountBefore = requests.filter((r) => r.method === "POST").length;
    let firstSubmit!: Promise<void>;
    let secondSubmit!: Promise<void>;
    act(() => {
      firstSubmit = result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
      secondSubmit = result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    expect(requests.filter((r) => r.method === "POST").length).toBe(
      postCountBefore + 1,
    );
    pendingCreate.resolve(jsonResponse({ webhook: HOOK_B }, 201));
    await act(async () => {
      await Promise.all([firstSubmit, secondSubmit]);
    });
  });

  it("ignores stale reloadWebhooks responses and avoids state updates after unmount", async () => {
    const firstLoad = deferred<Response>();
    const secondLoad = deferred<Response>();
    const pendingDelete = deferred<Response>();
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
        if ((init.method ?? "GET") === "GET") {
          getCount += 1;
          return getCount === 1 ? firstLoad.promise : secondLoad.promise;
        }
        return pendingDelete.promise;
      }),
    );

    const setBusy = vi.fn();
    const setNotice = vi.fn();
    const { result, unmount } = renderHook(
      () =>
        useNotificationWebhooks({
          setBusy,
          setNotice,
          onLogsChanged: vi.fn(),
        }),
      { wrapper },
    );

    let load1!: Promise<void>;
    let load2!: Promise<void>;
    act(() => {
      load1 = result.current.reloadWebhooks();
      load2 = result.current.reloadWebhooks();
    });

    secondLoad.resolve(jsonResponse({ webhooks: [HOOK_B] }));
    await act(async () => {
      await load2;
    });
    await waitFor(() =>
      expect(result.current.webhooks.map((w) => w.id)).toEqual(["wh-2"]),
    );

    firstLoad.resolve(jsonResponse({ webhooks: [HOOK_A] }));
    await act(async () => {
      await load1;
    });
    expect(result.current.webhooks.map((w) => w.id)).toEqual(["wh-2"]);

    let deletePromise!: Promise<void>;
    act(() => {
      deletePromise = result.current.handleDeleteWebhook(HOOK_B);
    });
    const busyCallsBeforeUnmount = setBusy.mock.calls.length;
    const noticeCallsBeforeUnmount = setNotice.mock.calls.length;
    unmount();

    pendingDelete.reject(new Error("after unmount"));
    await deletePromise;
    expect(setBusy.mock.calls.length).toBe(busyCallsBeforeUnmount);
    expect(setNotice.mock.calls.length).toBe(noticeCallsBeforeUnmount);
  });

  it("shares an external busyRef to block concurrent webhook mutations while another notification action is busy", async () => {
    const fetchSpy = vi.fn(async () => jsonResponse({ webhook: HOOK_B }, 201));
    vi.stubGlobal("fetch", fetchSpy);

    const sharedBusyRef = { current: "push-enable" as string | null };
    const { result } = renderHook(
      () =>
        useNotificationWebhooks({
          busyRef: sharedBusyRef,
          setBusy: vi.fn(),
          setNotice: vi.fn(),
          onLogsChanged: vi.fn(),
        }),
      { wrapper },
    );

    act(() => {
      result.current.setName("Blocked Hook");
      result.current.setUrl("https://hooks.example/blocked");
    });
    await act(async () => {
      await result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    sharedBusyRef.current = null;
    await act(async () => {
      await result.current.handleSubmitWebhook({
        preventDefault() {},
      } as never);
    });
    const postCalls = fetchSpy.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === "POST",
    );
    expect(postCalls).toHaveLength(1);
  });
});
