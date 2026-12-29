import { createElement, type FormEvent, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PasskeyDto, StandInTokenDto } from "@muse/shared";
import { usePasskeys } from "../src/hooks/use-passkeys";
import { useVaultSettings } from "../src/hooks/use-vault-settings";
import { LocaleProvider } from "../src/lib/i18n";

const { mockBrowserSupportsWebAuthn, mockStartRegistration } = vi.hoisted(
  () => ({
    mockBrowserSupportsWebAuthn: vi.fn(() => true),
    mockStartRegistration: vi.fn(),
  }),
);

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: mockBrowserSupportsWebAuthn,
  startRegistration: mockStartRegistration,
}));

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

function makeToken(
  id: string,
  overrides: Partial<StandInTokenDto> = {},
): StandInTokenDto {
  return {
    id,
    label: `Token ${id}`,
    tokenPrefix: `muse_st_${id}`,
    allowedHosts: ["api.github.com"],
    allowedMethods: null,
    vaultScope: "vault",
    vaultName: "github_pat",
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function makePasskey(
  id: string,
  overrides: Partial<PasskeyDto> = {},
): PasskeyDto {
  return {
    id,
    name: `Passkey ${id}`,
    transports: ["internal"],
    deviceType: "singleDevice",
    backedUp: false,
    createdAt: "2026-12-29T00:00:00.000Z",
    lastUsedAt: null,
    ...overrides,
  };
}

function fakeSubmitEvent(): FormEvent<HTMLFormElement> {
  return { preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>;
}

describe("Ticket 01 v19 useVaultSettings concurrency and StrictMode hardening", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("reconciles late initial Promise.all without dropping models/connectors/mcp or existing tokens, suppresses late reject, and strips raw token secret", async () => {
    const staleTokensGet = deferred<Response>();
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(
            jsonResponse({
              providers: [
                {
                  id: "openai",
                  label: "OpenAI",
                  configured: true,
                  keyMasked: "sk-••1234",
                },
              ],
              routes: {},
            }),
          );
        }
        if (url === "/api/connectors") {
          return Promise.resolve(
            jsonResponse({
              connectors: [{ id: "google", configured: true }],
            }),
          );
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(
            jsonResponse({
              servers: [
                { id: "mcp-1", name: "Docs", headerNames: [], envNames: [] },
              ],
            }),
          );
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          getCount += 1;
          return staleTokensGet.promise;
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return Promise.resolve(
            jsonResponse(
              {
                standInToken: {
                  ...makeToken("st-new", {
                    label: "GitHub New",
                    tokenPrefix: "muse_st_abc123",
                  }),
                  token: "muse_st_abc123_FULL_SECRET_VALUE",
                },
              },
              201,
            ),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useVaultSettings(), { wrapper });
    expect(getCount).toBe(1);

    act(() => {
      result.current.setLabel("GitHub New");
      result.current.setHosts("api.github.com");
      result.current.setScope("vault");
      result.current.setVaultName("github_pat");
    });

    await act(async () => {
      await result.current.createToken(fakeSubmitEvent());
    });

    expect(result.current.tokens.map((item) => item.id)).toEqual(["st-new"]);
    expect("token" in result.current.tokens[0]!).toBe(false);
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Stand-in Token created (muse_st_abc123…). Copy it now; only the hash is stored.",
    });

    // Late initial load resolves: models/connectors/mcp hydrate and pre-existing tokens merge cleanly with created token.
    await act(async () => {
      staleTokensGet.resolve(
        jsonResponse({ standInTokens: [makeToken("st-old")] }),
      );
      await Promise.resolve();
    });

    expect(result.current.maskedKeys.map((item) => item.id)).toEqual(["openai"]);
    expect(result.current.connectors?.connectors.map((c) => c.id)).toEqual([
      "google",
    ]);
    expect(result.current.mcp?.servers.map((s) => s.id)).toEqual(["mcp-1"]);
    expect(result.current.tokens.map((item) => item.id)).toEqual([
      "st-old",
      "st-new",
    ]);
    expect(result.current.notice?.kind).toBe("ok");

    // Second hook instance checks late initial reject after createToken.
    const staleRejectGet = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return staleRejectGet.promise;
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return Promise.resolve(
            jsonResponse(
              {
                standInToken: {
                  ...makeToken("st-2", { tokenPrefix: "muse_st_def456" }),
                  token: "muse_st_def456_SECRET",
                },
              },
              201,
            ),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const second = renderHook(() => useVaultSettings(), { wrapper });
    act(() => {
      second.result.current.setLabel("Token 2");
      second.result.current.setHosts("api.example.com");
      second.result.current.setVaultName("example_key");
    });
    await act(async () => {
      await second.result.current.createToken(fakeSubmitEvent());
    });
    await act(async () => {
      staleRejectGet.reject(new Error("late network failure"));
      await Promise.resolve();
    });

    expect(second.result.current.tokens.map((item) => item.id)).toEqual(["st-2"]);
    expect(second.result.current.notice).toEqual({
      kind: "ok",
      text: "Stand-in Token created (muse_st_def456…). Copy it now; only the hash is stored.",
    });
  });

  it("suppresses stale initial load resolve and reject after deleteToken", async () => {
    const staleGet = deferred<Response>();
    const token = makeToken("st-1");

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return staleGet.promise;
        }
        if (url === "/api/sentinel/standin-tokens/st-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useVaultSettings(), { wrapper });
    await act(async () => {
      await result.current.deleteToken(token);
    });
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Stand-in Token removed.",
    });

    await act(async () => {
      staleGet.resolve(jsonResponse({ standInTokens: [token] }));
      await Promise.resolve();
    });
    expect(result.current.tokens).toEqual([]);
    expect(result.current.notice).toEqual({
      kind: "ok",
      text: "Stand-in Token removed.",
    });

    // Reject path.
    const staleReject = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return staleReject.promise;
        }
        if (url === "/api/sentinel/standin-tokens/st-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const second = renderHook(() => useVaultSettings(), { wrapper });
    await act(async () => {
      await second.result.current.deleteToken(token);
    });
    await act(async () => {
      staleReject.reject(new Error("late failure"));
      await Promise.resolve();
    });
    expect(second.result.current.tokens).toEqual([]);
    expect(second.result.current.notice).toEqual({
      kind: "ok",
      text: "Stand-in Token removed.",
    });
  });

  it("tracks deletingId, blocks same-tick duplicate/cross mutations, and unlocks after failure", async () => {
    const tokenA = makeToken("st-a");
    const tokenB = makeToken("st-b");
    const pendingCreate = deferred<Response>();
    const pendingDeleteFail = deferred<Response>();
    let postCalls = 0;
    let deleteCalls = 0;
    let failDelete = true;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [tokenA, tokenB] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          postCalls += 1;
          return pendingCreate.promise;
        }
        if (url === "/api/sentinel/standin-tokens/st-a" && method === "DELETE") {
          deleteCalls += 1;
          return failDelete
            ? pendingDeleteFail.promise
            : Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => useVaultSettings(), { wrapper });
    await waitFor(() => expect(result.current.tokens).toHaveLength(2));

    act(() => {
      result.current.setLabel("New Token");
      result.current.setHosts("api.github.com");
      result.current.setVaultName("gh_key");
    });

    // Same-tick duplicate create + concurrent delete are blocked synchronously.
    await act(async () => {
      void result.current.createToken(fakeSubmitEvent());
      void result.current.createToken(fakeSubmitEvent());
      void result.current.deleteToken(tokenA);
    });
    expect(postCalls).toBe(1);
    expect(deleteCalls).toBe(0);
    expect(result.current.busy).toBe(true);
    expect(result.current.deletingId).toBeNull();

    await act(async () => {
      pendingCreate.resolve(
        jsonResponse(
          {
            standInToken: {
              ...makeToken("st-c", { tokenPrefix: "muse_st_ccc111" }),
              token: "muse_st_ccc111_secret",
            },
          },
          201,
        ),
      );
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.tokens.map((item) => item.id)).toEqual([
      "st-a",
      "st-b",
      "st-c",
    ]);

    // Same-tick duplicate delete + concurrent create track deletingId accurately.
    await act(async () => {
      void result.current.deleteToken(tokenA);
      void result.current.deleteToken(tokenB);
      void result.current.createToken(fakeSubmitEvent());
    });
    expect(deleteCalls).toBe(1);
    expect(postCalls).toBe(1);
    expect(result.current.busy).toBe(true);
    expect(result.current.deletingId).toBe("st-a");

    await act(async () => {
      pendingDeleteFail.resolve(
        jsonResponse(
          { error: { code: "INTERNAL", message: "Delete failed" } },
          500,
        ),
      );
    });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.deletingId).toBeNull();
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Delete failed",
    });

    // Retry succeeds after unlock.
    failDelete = false;
    await act(async () => {
      await result.current.deleteToken(tokenA);
    });
    expect(deleteCalls).toBe(2);
    expect(result.current.deletingId).toBeNull();
    expect(result.current.tokens.map((item) => item.id)).toEqual(["st-b", "st-c"]);
  });

  it("recovers cleanly under StrictMode and ignores late responses after unmount", async () => {
    const firstGet = deferred<Response>();
    const secondGet = deferred<Response>();
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          getCount += 1;
          return getCount === 1 ? firstGet.promise : secondGet.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result, unmount } = renderHook(() => useVaultSettings(), {
      wrapper,
      reactStrictMode: true,
    });
    expect(getCount).toBe(2);

    await act(async () => {
      firstGet.resolve(jsonResponse({ standInTokens: [makeToken("stale")] }));
      await Promise.resolve();
    });
    expect(result.current.tokens).toEqual([]);

    await act(async () => {
      secondGet.resolve(jsonResponse({ standInTokens: [makeToken("fresh")] }));
    });
    await waitFor(() =>
      expect(result.current.tokens.map((item) => item.id)).toEqual(["fresh"]),
    );

    // Unmount mid-create does not throw or warn.
    const pendingPost = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return pendingPost.promise;
        }
        return Promise.resolve(jsonResponse({ standInTokens: [] }));
      }),
    );
    unmount();

    const second = renderHook(() => useVaultSettings(), { wrapper });
    act(() => {
      second.result.current.setLabel("Unmount Token");
      second.result.current.setHosts("api.github.com");
      second.result.current.setVaultName("unmount_key");
    });
    let createPromise!: Promise<void>;
    act(() => {
      createPromise = second.result.current.createToken(fakeSubmitEvent());
    });
    second.unmount();
    await act(async () => {
      pendingPost.resolve(
        jsonResponse(
          {
            standInToken: {
              ...makeToken("after-unmount"),
              token: "muse_st_after_unmount_secret",
            },
          },
          201,
        ),
      );
      await createPromise;
    });
  });
});

describe("Ticket 01 v19 usePasskeys StrictMode, sequence, and busyRef hardening", () => {
  let secureContextDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
    secureContextDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "isSecureContext",
    );
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });
    mockBrowserSupportsWebAuthn.mockReturnValue(true);
    mockStartRegistration.mockReset();
  });

  afterEach(() => {
    if (secureContextDescriptor) {
      Object.defineProperty(window, "isSecureContext", secureContextDescriptor);
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("recovers cleanly under StrictMode and ignores stale first-mount GET /api/auth/passkeys", async () => {
    const firstGet = deferred<Response>();
    const secondGet = deferred<Response>();
    let getCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        if (String(input) === "/api/auth/passkeys" && (init.method ?? "GET") === "GET") {
          getCount += 1;
          return getCount === 1 ? firstGet.promise : secondGet.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePasskeys(), {
      wrapper,
      reactStrictMode: true,
    });
    expect(getCount).toBe(2);
    expect(result.current.loading).toBe(true);

    await act(async () => {
      firstGet.resolve(jsonResponse({ passkeys: [makePasskey("stale")] }));
      await Promise.resolve();
    });
    expect(result.current.passkeys).toEqual([]);
    expect(result.current.loading).toBe(true);

    await act(async () => {
      secondGet.resolve(jsonResponse({ passkeys: [makePasskey("fresh")] }));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.passkeys.map((item) => item.id)).toEqual(["fresh"]);
  });

  it("suppresses stale initial GET /api/auth/passkeys resolve and reject after register, rename, and delete", async () => {
    const pk1 = makePasskey("pk-1", { name: "MacBook" });
    const pkNew = makePasskey("pk-new", { name: "YubiKey" });
    const pkRenamed = makePasskey("pk-1", { name: "MacBook Pro" });
    mockStartRegistration.mockResolvedValue({ id: "cred-1" });

    // Register vs stale resolve.
    const staleAfterReg = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return staleAfterReg.promise;
        }
        if (url === "/api/auth/passkeys/register/options" && method === "POST") {
          return Promise.resolve(jsonResponse({ flowId: "f-1", options: {} }));
        }
        if (url === "/api/auth/passkeys/register/verify" && method === "POST") {
          return Promise.resolve(jsonResponse({ passkey: pkNew }, 201));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const regHook = renderHook(() => usePasskeys(), { wrapper });
    await act(async () => {
      await regHook.result.current.handleRegister();
    });
    await act(async () => {
      staleAfterReg.resolve(jsonResponse({ passkeys: [pk1] }));
      await Promise.resolve();
    });
    expect(regHook.result.current.loading).toBe(false);
    // Late initial GET merges pre-existing pk-1 alongside newly registered pk-new without dropping either.
    expect(regHook.result.current.passkeys.map((item) => item.id)).toEqual([
      "pk-1",
      "pk-new",
    ]);

    // Rename vs stale reject.
    const staleAfterRename = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return staleAfterRename.promise;
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "PATCH") {
          return Promise.resolve(jsonResponse({ passkey: pkRenamed }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const renameHook = renderHook(() => usePasskeys(), { wrapper });
    act(() => {
      renameHook.result.current.startRename(pk1);
      renameHook.result.current.setRenameDraft("MacBook Pro");
    });
    await act(async () => {
      await renameHook.result.current.commitRename(pk1);
    });
    await act(async () => {
      staleAfterRename.reject(new Error("late rename load error"));
      await Promise.resolve();
    });
    expect(renameHook.result.current.loading).toBe(false);
    expect(renameHook.result.current.notice).toEqual({
      kind: "ok",
      text: "Passkey renamed.",
    });

    // Delete vs stale resolve.
    const staleAfterDelete = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return staleAfterDelete.promise;
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "DELETE") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const deleteHook = renderHook(() => usePasskeys(), { wrapper });
    await act(async () => {
      await deleteHook.result.current.handleDelete(pk1);
    });
    await act(async () => {
      staleAfterDelete.resolve(jsonResponse({ passkeys: [pk1] }));
      await Promise.resolve();
    });
    expect(deleteHook.result.current.loading).toBe(false);
    expect(deleteHook.result.current.passkeys).toEqual([]);
  });

  it("blocks same-tick duplicate and cross-operation mutations with busyRef and unlocks on error", async () => {
    const pk1 = makePasskey("pk-1", { name: "Laptop" });
    const pendingOptions = deferred<Response>();
    const pendingRename = deferred<Response>();
    const pendingDelete = deferred<Response>();
    let optionsCalls = 0;
    let renameCalls = 0;
    let deleteCalls = 0;
    mockStartRegistration.mockRejectedValueOnce(
      new DOMException("cancelled", "NotAllowedError"),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return Promise.resolve(jsonResponse({ passkeys: [pk1] }));
        }
        if (url === "/api/auth/passkeys/register/options" && method === "POST") {
          optionsCalls += 1;
          return pendingOptions.promise;
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "PATCH") {
          renameCalls += 1;
          return pendingRename.promise;
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "DELETE") {
          deleteCalls += 1;
          return pendingDelete.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { result } = renderHook(() => usePasskeys(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.startRename(pk1);
      result.current.setRenameDraft("Workstation");
    });

    // Same-tick register + register + rename + delete -> only first register runs.
    await act(async () => {
      void result.current.handleRegister();
      void result.current.handleRegister();
      void result.current.commitRename(pk1);
      void result.current.handleDelete(pk1);
    });
    expect(optionsCalls).toBe(1);
    expect(renameCalls).toBe(0);
    expect(deleteCalls).toBe(0);
    expect(result.current.registering).toBe(true);

    // Resolve options; mockStartRegistration rejects -> busyRef must unlock.
    await act(async () => {
      pendingOptions.resolve(jsonResponse({ flowId: "f-err", options: {} }));
    });
    await waitFor(() => expect(result.current.registering).toBe(false));
    expect(result.current.notice).toEqual({
      kind: "error",
      text: "Passkey creation was cancelled or timed out.",
    });

    // Same-tick rename + rename + delete -> only first rename runs.
    await act(async () => {
      void result.current.commitRename(pk1);
      void result.current.commitRename(pk1);
      void result.current.handleDelete(pk1);
    });
    expect(renameCalls).toBe(1);
    expect(deleteCalls).toBe(0);
    expect(result.current.renaming).toBe(true);

    await act(async () => {
      pendingRename.resolve(
        jsonResponse({ passkey: { ...pk1, name: "Workstation" } }),
      );
    });
    await waitFor(() => expect(result.current.renaming).toBe(false));

    // Same-tick delete + delete + register -> only first delete runs.
    await act(async () => {
      void result.current.handleDelete(pk1);
      void result.current.handleDelete(pk1);
      void result.current.handleRegister();
    });
    expect(deleteCalls).toBe(1);
    expect(optionsCalls).toBe(1);
    expect(result.current.deletingId).toBe("pk-1");

    await act(async () => {
      pendingDelete.resolve(new Response(null, { status: 204 }));
    });
    await waitFor(() => expect(result.current.deletingId).toBeNull());
    expect(result.current.passkeys).toEqual([]);
  });

  it("aborts registration flow cleanly when unmounted mid-options or mid-startRegistration", async () => {
    const pendingOptions = deferred<Response>();
    let verifyCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return Promise.resolve(jsonResponse({ passkeys: [] }));
        }
        if (url === "/api/auth/passkeys/register/options" && method === "POST") {
          return pendingOptions.promise;
        }
        if (url === "/api/auth/passkeys/register/verify" && method === "POST") {
          verifyCalls += 1;
          return Promise.resolve(jsonResponse({ passkey: makePasskey("pk-x") }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const first = renderHook(() => usePasskeys(), { wrapper });
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    let regPromise1!: Promise<void>;
    act(() => {
      regPromise1 = first.result.current.handleRegister();
    });
    first.unmount();
    await act(async () => {
      pendingOptions.resolve(jsonResponse({ flowId: "f-1", options: {} }));
      await regPromise1;
    });
    expect(mockStartRegistration).not.toHaveBeenCalled();
    expect(verifyCalls).toBe(0);

    // Unmount mid-startRegistration stops before calling register/verify.
    const pendingStart = deferred<unknown>();
    mockStartRegistration.mockReturnValueOnce(pendingStart.promise);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return Promise.resolve(jsonResponse({ passkeys: [] }));
        }
        if (url === "/api/auth/passkeys/register/options" && method === "POST") {
          return Promise.resolve(jsonResponse({ flowId: "f-2", options: {} }));
        }
        if (url === "/api/auth/passkeys/register/verify" && method === "POST") {
          verifyCalls += 1;
          return Promise.resolve(jsonResponse({ passkey: makePasskey("pk-y") }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const second = renderHook(() => usePasskeys(), { wrapper });
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    let regPromise2!: Promise<void>;
    act(() => {
      regPromise2 = second.result.current.handleRegister();
    });
    await waitFor(() => expect(mockStartRegistration).toHaveBeenCalledTimes(1));
    second.unmount();
    await act(async () => {
      pendingStart.resolve({ id: "cred-2" });
      await regPromise2;
    });
    expect(verifyCalls).toBe(0);
  });
});
