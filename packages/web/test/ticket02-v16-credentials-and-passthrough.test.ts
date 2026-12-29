import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PassthroughDomainDto,
  PermissionOverviewGroup,
  WebsiteCredentialDto,
} from "@muse/shared";
import { usePassthroughDomains } from "../src/hooks/use-passthrough-domains";
import { usePermissionsSettings } from "../src/hooks/use-settings-panels";
import { useWebsiteCredentials } from "../src/hooks/use-website-credentials";
import { LocaleProvider } from "../src/lib/i18n";

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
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

const CREDENTIAL: WebsiteCredentialDto = {
  id: "cred-1",
  url: "https://example.com/login",
  host: "example.com",
  name: "Example",
  username: "owner@example.com",
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

const DOMAIN: PassthroughDomainDto = {
  id: "pt-1",
  domain: "direct.example.com",
  description: "Local gateway",
  enabled: true,
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

const OVERVIEW_GROUPS: PermissionOverviewGroup[] = [
  {
    id: "direct_network",
    count: 1,
    items: [
      {
        id: "pt-1",
        name: "direct.example.com",
        detail: "Local gateway",
        effect: "allow",
        kind: "direct_network",
        referenceId: "pt-1",
      },
    ],
  },
];

async function flushMicrotasks(ticks = 6) {
  await act(async () => {
    for (let i = 0; i < ticks; i += 1) {
      await Promise.resolve();
    }
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v16 useWebsiteCredentials hardening", () => {
  it("blocks duplicate create and delete calls synchronously via busyRef", async () => {
    const createGate = deferred<Response>();
    const deleteGate = deferred<Response>();
    const calls: Array<{ method: string; url: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url === "/api/credentials" && method === "GET") {
          return Promise.resolve(jsonResponse({ credentials: [] }));
        }
        if (url === "/api/credentials" && method === "POST") {
          return createGate.promise;
        }
        if (url === "/api/credentials/cred-1" && method === "DELETE") {
          return deleteGate.promise;
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(() => useWebsiteCredentials(), { wrapper });
    await flushMicrotasks();

    act(() => {
      result.current.setField("url", CREDENTIAL.url);
      result.current.setField("name", CREDENTIAL.name);
      result.current.setField("username", CREDENTIAL.username);
      result.current.setField("password", "s3cr3t-value");
    });

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    await act(async () => {
      p1 = result.current.submit();
      p2 = result.current.submit();
      await Promise.resolve();
    });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);

    await act(async () => {
      createGate.resolve(jsonResponse({ credential: CREDENTIAL }, 201));
      await Promise.all([p1, p2]);
    });
    expect(result.current.credentials).toEqual([CREDENTIAL]);

    let d1!: Promise<void>;
    let d2!: Promise<void>;
    await act(async () => {
      d1 = result.current.remove(CREDENTIAL);
      d2 = result.current.remove(CREDENTIAL);
      await Promise.resolve();
    });
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);

    await act(async () => {
      deleteGate.resolve(new Response(null, { status: 204 }));
      await Promise.all([d1, d2]);
    });
    expect(result.current.credentials).toEqual([]);
  });

  it("auto-hides revealed passwords after default 30s timeout and clears timers on hide, edit, delete, and unmount", async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/credentials" && method === "GET") {
          return Promise.resolve(jsonResponse({ credentials: [CREDENTIAL] }));
        }
        if (url === "/api/credentials/cred-1/reveal" && method === "POST") {
          return Promise.resolve(
            jsonResponse({ credentialId: "cred-1", password: "revealed-secret" }),
          );
        }
        if (url === "/api/credentials/cred-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result, unmount } = renderHook(() => useWebsiteCredentials(), {
      wrapper,
    });
    await flushMicrotasks();

    // Default 30s auto-expiry
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("revealed-secret");

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(result.current.revealed["cred-1"]).toBe("revealed-secret");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();

    // Manual hide clears timer
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("revealed-secret");
    const clearsBeforeHide = clearTimeoutSpy.mock.calls.length;
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsBeforeHide);

    // startEdit hides immediately and clears timer
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("revealed-secret");
    const clearsBeforeEdit = clearTimeoutSpy.mock.calls.length;
    act(() => {
      result.current.startEdit(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsBeforeEdit);

    // remove hides immediately and clears timer
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("revealed-secret");
    const clearsBeforeDelete = clearTimeoutSpy.mock.calls.length;
    await act(async () => {
      await result.current.remove(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(
      clearsBeforeDelete,
    );

    // unmount clears pending timer
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    const clearsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    unmount();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(
      clearsBeforeUnmount,
    );
  });

  it("ignores late responses after unmount via mountedRef", async () => {
    const listGate = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => listGate.promise),
    );

    const { unmount } = renderHook(() => useWebsiteCredentials(), { wrapper });
    unmount();

    await act(async () => {
      listGate.resolve(jsonResponse({ credentials: [CREDENTIAL] }));
      await Promise.resolve();
    });
  });

  it("copies unrevealed password without storing plaintext in revealed, reuses revealed password, and surfaces clipboard errors", async () => {
    let revealCalls = 0;
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/credentials" && method === "GET") {
          return Promise.resolve(jsonResponse({ credentials: [CREDENTIAL] }));
        }
        if (url === "/api/credentials/cred-1/reveal" && method === "POST") {
          revealCalls += 1;
          return Promise.resolve(
            jsonResponse({ credentialId: "cred-1", password: "secret-copy-pw" }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(() => useWebsiteCredentials(), { wrapper });
    await flushMicrotasks();

    // Copy while unrevealed: fetches once, does NOT populate revealed state
    await act(async () => {
      await result.current.copyPassword(CREDENTIAL);
    });
    expect(revealCalls).toBe(1);
    expect(writeText).toHaveBeenCalledWith("secret-copy-pw");
    expect(result.current.revealed["cred-1"]).toBeUndefined();
    expect(result.current.notice?.kind).toBe("ok");
    expect(result.current.notice?.text).not.toContain("secret-copy-pw");

    // Reveal, then copy: reuses revealed value without extra reveal call
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(revealCalls).toBe(2);
    await act(async () => {
      await result.current.copyPassword(CREDENTIAL);
    });
    expect(revealCalls).toBe(2);
    expect(writeText).toHaveBeenCalledTimes(2);

    // Clipboard failure surfaces error notice
    writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
    await act(async () => {
      await result.current.copyPassword(CREDENTIAL);
    });
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("Clipboard denied");

    // Missing clipboard API surfaces localized error notice WITHOUT fetching plaintext reveal
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    const unrevealedCred: WebsiteCredentialDto = {
      ...CREDENTIAL,
      id: "cred-unrevealed",
    };
    const revealCallsBeforeMissingClipboard = revealCalls;
    await act(async () => {
      await result.current.copyPassword(unrevealedCred);
    });
    expect(result.current.notice?.kind).toBe("error");
    expect(revealCalls).toBe(revealCallsBeforeMissingClipboard);
  });

  it("drops stale in-flight reveal responses after edit/delete and stale initial GET after create", async () => {
    const initialLoadGate = deferred<Response>();
    const revealGate = deferred<Response>();
    const createdCred: WebsiteCredentialDto = {
      ...CREDENTIAL,
      id: "cred-created",
      name: "Created First",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/credentials" && method === "GET") {
          return initialLoadGate.promise;
        }
        if (url === "/api/credentials" && method === "POST") {
          return Promise.resolve(jsonResponse({ credential: createdCred }, 201));
        }
        if (url === "/api/credentials/cred-created/reveal" && method === "POST") {
          return revealGate.promise;
        }
        if (url === "/api/credentials/cred-created" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(() => useWebsiteCredentials(), { wrapper });

    // Create while initial GET is still in flight; late GET must not clobber the created row
    act(() => {
      result.current.setField("url", createdCred.url);
      result.current.setField("name", createdCred.name);
      result.current.setField("username", createdCred.username);
      result.current.setField("password", "fresh-secret-pw");
    });
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.credentials.map((c) => c.id)).toEqual(["cred-created"]);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      initialLoadGate.resolve(jsonResponse({ credentials: [CREDENTIAL] }));
      await flushMicrotasks();
    });
    expect(result.current.credentials.map((c) => c.id)).toEqual(["cred-created"]);

    // Start reveal, then delete before reveal resolves; late reveal must NOT resurrect plaintext
    let pendingReveal!: Promise<void>;
    act(() => {
      pendingReveal = result.current.toggleReveal(createdCred);
    });
    await act(async () => {
      await result.current.remove(createdCred);
    });
    expect(result.current.credentials).toEqual([]);

    await act(async () => {
      revealGate.resolve(
        jsonResponse({ credentialId: "cred-created", password: "leaked-deleted-pw" }),
      );
      await pendingReveal;
    });
    expect(result.current.revealed["cred-created"]).toBeUndefined();
  });
});

describe("Ticket 02 v16 usePassthroughDomains and usePermissionsSettings composition", () => {
  it("adds domains with optional description, omits blank description, toggles enabled live, guards concurrency, and keeps previous state on failure", async () => {
    const onMutated = vi.fn();
    const createGate = deferred<Response>();
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    let shouldFailToggle = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url, body });

        if (url === "/api/sentinel/passthrough" && method === "POST") {
          if ((body as { domain?: string }).domain === "first.example.com") {
            return createGate.promise;
          }
          return Promise.resolve(
            jsonResponse(
              {
                passthroughDomain: {
                  ...DOMAIN,
                  id: "pt-3",
                  domain: (body as { domain: string }).domain,
                  description: null,
                },
              },
              201,
            ),
          );
        }
        if (url === "/api/sentinel/passthrough/pt-2" && method === "PUT") {
          if (shouldFailToggle) {
            return Promise.resolve(
              jsonResponse({ error: { message: "toggle failed" } }, 500),
            );
          }
          return Promise.resolve(
            jsonResponse({
              passthroughDomain: {
                ...DOMAIN,
                id: "pt-2",
                domain: "first.example.com",
                description: "Bypass note",
                enabled: (body as { enabled: boolean }).enabled,
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(
      () => usePassthroughDomains({ onMutated }),
      { wrapper },
    );

    act(() => {
      result.current.setDomainDraft("  first.example.com  ");
      result.current.setDomainDescriptionDraft("  Bypass note  ");
    });

    let add1!: Promise<void>;
    let add2!: Promise<void>;
    await act(async () => {
      add1 = result.current.addDomain();
      add2 = result.current.addDomain();
      await Promise.resolve();
    });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      domain: "first.example.com",
      description: "Bypass note",
    });

    await act(async () => {
      createGate.resolve(
        jsonResponse(
          {
            passthroughDomain: {
              ...DOMAIN,
              id: "pt-2",
              domain: "first.example.com",
              description: "Bypass note",
              enabled: true,
            },
          },
          201,
        ),
      );
      await Promise.all([add1, add2]);
    });
    expect(result.current.domainDraft).toBe("");
    expect(result.current.domainDescriptionDraft).toBe("");
    expect(result.current.domains).toHaveLength(1);
    expect(onMutated).toHaveBeenCalledTimes(1);

    // Blank description is omitted from payload
    act(() => {
      result.current.setDomainDraft("nodesc.example.com");
      result.current.setDomainDescriptionDraft("   ");
    });
    await act(async () => {
      await result.current.addDomain();
    });
    expect(calls.filter((c) => c.method === "POST")[1]?.body).toEqual({
      domain: "nodesc.example.com",
    });

    // Toggle off
    await act(async () => {
      await result.current.toggleDomain(result.current.domains[0]!, false);
    });
    expect(result.current.domains[0]?.enabled).toBe(false);
    expect(result.current.notice?.kind).toBe("ok");

    // Failed toggle keeps previous enabled state
    shouldFailToggle = true;
    await act(async () => {
      await result.current.toggleDomain(result.current.domains[0]!, true);
    });
    expect(result.current.domains[0]?.enabled).toBe(false);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.text).toContain("toggle failed");
  });

  it("composes passthrough domain state and actions through usePermissionsSettings", async () => {
    let domains = [DOMAIN];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return Promise.resolve(jsonResponse({ passthroughDomains: domains }));
        }
        if (url === "/api/settings/permissions-overview" && method === "GET") {
          return Promise.resolve(jsonResponse({ groups: OVERVIEW_GROUPS }));
        }
        if (url === "/api/sentinel/passthrough/pt-1" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            enabled: boolean;
          };
          domains = domains.map((d) =>
            d.id === "pt-1" ? { ...d, enabled: body.enabled } : d,
          );
          return Promise.resolve(
            jsonResponse({ passthroughDomain: domains[0] }),
          );
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          domains = [{ ...DOMAIN, enabled: true }];
          return Promise.resolve(
            jsonResponse({
              presets: { connectorDefault: "partial", networkDefault: "partial" },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await flushMicrotasks();

    expect(result.current.domains).toEqual([DOMAIN]);
    act(() => result.current.setDomainDescriptionDraft("note"));
    expect(result.current.domainDescriptionDraft).toBe("note");

    await act(async () => {
      await result.current.toggleDomain(DOMAIN, false);
    });
    expect(result.current.domains[0]?.enabled).toBe(false);

    await act(async () => {
      await result.current.resetDefaults();
    });
    expect(result.current.domains[0]?.enabled).toBe(true);
  });

  it("suppresses onNotice and onMutated when a toggle request settles after unmount", async () => {
    const toggleGate = deferred<Response>();
    const onNotice = vi.fn();
    const onMutated = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => toggleGate.promise),
    );

    const { result, unmount } = renderHook(
      () => usePassthroughDomains({ onNotice, onMutated }),
      { wrapper },
    );

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.toggleDomain(DOMAIN, false);
    });
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(onNotice).toHaveBeenLastCalledWith(null);

    unmount();

    await act(async () => {
      toggleGate.resolve(
        jsonResponse({ error: { message: "late failure" } }, 500),
      );
      await pending;
    });

    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(onMutated).not.toHaveBeenCalled();

    // Also verify late success does not invoke onNotice or onMutated
    const successGate = deferred<Response>();
    const onNoticeSuccess = vi.fn();
    const onMutatedSuccess = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => successGate.promise),
    );

    const second = renderHook(
      () =>
        usePassthroughDomains({
          onNotice: onNoticeSuccess,
          onMutated: onMutatedSuccess,
        }),
      { wrapper },
    );
    let pendingSuccess!: Promise<void>;
    act(() => {
      pendingSuccess = second.result.current.toggleDomain(DOMAIN, false);
    });
    expect(onNoticeSuccess).toHaveBeenCalledTimes(1);
    second.unmount();

    await act(async () => {
      successGate.resolve(
        jsonResponse({ passthroughDomain: { ...DOMAIN, enabled: false } }),
      );
      await pendingSuccess;
    });
    expect(onNoticeSuccess).toHaveBeenCalledTimes(1);
    expect(onMutatedSuccess).not.toHaveBeenCalled();
  });
});
