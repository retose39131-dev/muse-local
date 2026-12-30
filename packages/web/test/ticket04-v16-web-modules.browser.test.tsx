import type { ReactNode } from "react";
import { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_PERMISSION_DEFAULTS,
  type PassthroughDomainDto,
  type PermissionOverviewGroup,
  type UsageOverviewResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import type { AccentColor, Theme } from "../src/lib/theme";
import { GeneralSettingsPanel } from "../src/components/settings/general-settings-panel";
import { useBrowserSettings } from "../src/hooks/use-browser-settings";
import { useVaultSettings } from "../src/hooks/use-vault-settings";
import { usePermissionsSettings } from "../src/hooks/use-permissions-settings";
import { useSystemFiles } from "../src/hooks/use-system-files";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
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

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Slice 2: split settings panel hooks", () => {
  it("loads browser permissions, rolls back failed edits, and guards cookie clears", async () => {
    const clearDeferred = deferred<Response>();
    let clearCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return jsonResponse({ permissions: { ...BROWSER_PERMISSION_DEFAULTS } });
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          return jsonResponse({ error: { message: "Permission update denied" } }, 500);
        }
        if (url === "/api/browser/state") {
          return jsonResponse({
            browser: {
              running: false,
              availability: "available",
              detail: null,
              tabCount: 0,
            },
          });
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          clearCalls += 1;
          return clearDeferred.promise;
        }
        return jsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 404);
      }),
    );

    const { result } = renderHook(() => useBrowserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.values.visit).toBe(BROWSER_PERMISSION_DEFAULTS.visit);
    expect(result.current.browser?.availability).toBe("available");

    await act(async () => {
      await result.current.setPermission("visit", "deny");
    });
    expect(result.current.values.visit).toBe(BROWSER_PERMISSION_DEFAULTS.visit);
    expect(result.current.notice?.kind).toBe("error");

    act(() => {
      void result.current.clearCookies();
      void result.current.clearCookies();
    });
    expect(clearCalls).toBe(1);
    expect(result.current.clearing).toBe(true);
    clearDeferred.resolve(jsonResponse({ ok: true }));
    await waitFor(() => expect(result.current.clearing).toBe(false));
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("loads Vault data, derives maskedKeys, validates required fields, and creates/deletes Stand-in Tokens", async () => {
    const token = {
      id: "tok-1",
      label: "GitHub Token",
      tokenPrefix: "muse_gh",
      allowedHosts: ["api.github.com"],
      vaultScope: "vault",
      vaultName: "gh_token",
      createdAt: "2026-12-28T10:00:00.000Z",
    };
    const createDeferred = deferred<Response>();
    let createCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/models") {
          return jsonResponse({
            providers: [
              {
                id: "openai",
                kind: "builtin",
                label: "OpenAI",
                keyMasked: "sk-***",
                configured: true,
                models: ["gpt-4o"],
                defaultModel: "gpt-4o",
              },
            ],
            routes: {},
          });
        }
        if (url === "/api/connectors") {
          return jsonResponse({ connectors: [], permissions: {} });
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [] });
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return jsonResponse({ standInTokens: [] });
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          createCalls += 1;
          return createDeferred.promise;
        }
        if (url === "/api/sentinel/standin-tokens/tok-1" && method === "DELETE") {
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 404);
      }),
    );

    const { result } = renderHook(() => useVaultSettings(), { wrapper });
    await waitFor(() => expect(result.current.maskedKeys).toHaveLength(1));
    expect(result.current.maskedKeys[0]).toEqual({
      id: "openai",
      label: "OpenAI",
      masked: "sk-***",
      configured: true,
    });

    await act(async () => {
      await result.current.createToken({ preventDefault: vi.fn() } as never);
    });
    expect(result.current.notice?.kind).toBe("error");
    expect(createCalls).toBe(0);

    act(() => {
      result.current.setLabel("GitHub Token");
      result.current.setHosts("api.github.com");
      result.current.setVaultName("gh_token");
    });

    act(() => {
      void result.current.createToken({ preventDefault: vi.fn() } as never);
      void result.current.createToken({ preventDefault: vi.fn() } as never);
    });
    expect(createCalls).toBe(1);
    expect(result.current.busy).toBe(true);
    createDeferred.resolve(jsonResponse({ standInToken: token }));
    await waitFor(() => expect(result.current.tokens).toHaveLength(1));
    expect(result.current.busy).toBe(false);
    expect(result.current.notice?.kind).toBe("ok");

    await act(async () => {
      await result.current.deleteToken(token);
    });
    expect(result.current.tokens).toEqual([]);
    expect(result.current.notice?.kind).toBe("ok");
  });

  it("loads permissions presets, rolls back failures, composes passthrough domains, and resets defaults", async () => {
    const initialDomain: PassthroughDomainDto = {
      id: "pt-1",
      domain: "internal.example",
      description: "Internal host",
      enabled: true,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    };
    const groups: PermissionOverviewGroup[] = [];
    let failNetwork = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/permission-presets" && method === "GET") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        if (url === "/api/settings/permission-presets" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
          if (body.networkDefault && failNetwork) {
            return jsonResponse({ error: { message: "Network preset error" } }, 500);
          }
          return jsonResponse({
            presets: {
              connectorDefault: body.connectorDefault ?? "partial",
              networkDefault: body.networkDefault ?? "partial",
            },
          });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse({ groups });
        }
        if (url === "/api/sentinel/passthrough" && method === "GET") {
          return jsonResponse({ passthroughDomains: [initialDomain] });
        }
        if (url === "/api/sentinel/passthrough" && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            domain: string;
            description?: string;
          };
          return jsonResponse({
            passthroughDomain: {
              id: "pt-2",
              domain: body.domain,
              description: body.description ?? null,
              enabled: true,
              createdAt: "2026-12-28T10:05:00.000Z",
              updatedAt: "2026-12-28T10:05:00.000Z",
            },
          });
        }
        if (url === "/api/sentinel/passthrough/pt-1" && method === "PUT") {
          return jsonResponse({
            passthroughDomain: { ...initialDomain, enabled: false },
          });
        }
        if (url === "/api/sentinel/passthrough/pt-2" && method === "DELETE") {
          return jsonResponse({ ok: true });
        }
        if (url === "/api/settings/permissions/reset" && method === "POST") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        return jsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 404);
      }),
    );

    const { result } = renderHook(() => usePermissionsSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.domains).toHaveLength(1);

    await act(async () => {
      await result.current.setConnector("always");
    });
    expect(result.current.connectorDefault).toBe("always");

    failNetwork = true;
    await act(async () => {
      await result.current.setNetwork("always");
    });
    expect(result.current.networkDefault).toBe("partial");
    expect(result.current.notice?.kind).toBe("error");

    act(() => {
      result.current.setDomainDraft("docs.example");
    });
    await act(async () => {
      await result.current.addDomain();
    });
    expect(result.current.domains.map((d) => d.domain)).toEqual([
      "internal.example",
      "docs.example",
    ]);

    await act(async () => {
      await result.current.toggleDomain(initialDomain, false);
    });
    expect(result.current.domains.find((d) => d.id === "pt-1")?.enabled).toBe(false);

    await act(async () => {
      await result.current.deleteDomain("pt-2");
    });
    expect(result.current.domains.map((d) => d.id)).toEqual(["pt-1"]);

    await act(async () => {
      await result.current.resetDefaults();
    });
    expect(result.current.connectorDefault).toBe("partial");
    expect(result.current.notice?.kind).toBe("ok");
  });
});

describe("Slice 3: useSystemFiles decomposition and stale-request safety", () => {
  it("navigates folders, ignores stale openPath responses, validates/creates files, saves/reverts, and protects core files", async () => {
    const slowOpen = deferred<Response>();
    const slowSave = deferred<Response>();
    const rootFiles = [
      {
        name: "SOUL.md",
        path: "SOUL.md",
        kind: "file",
        size: 10,
        updatedAt: "2026-12-28T10:00:00.000Z",
        description: "Core persona",
        editable: true,
        isCore: true,
      },
      {
        name: "notes",
        path: "notes",
        kind: "directory",
        size: null,
        updatedAt: null,
        description: "Sandbox 工作区目录",
        editable: false,
        isCore: false,
      },
    ];
    let folderFiles = [{ name: "a.md", kind: "file", size: 5 }];
    const deleted: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/system-files" && method === "GET") {
          return jsonResponse({ files: rootFiles });
        }
        if (url.startsWith("/api/sandbox/files?") && method === "GET") {
          return jsonResponse({ entries: folderFiles });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          const parsed = new URL(url, "http://localhost");
          const filePath = parsed.searchParams.get("path") ?? "";
          if (filePath === "slow.md") return slowOpen.promise;
          return jsonResponse({
            name: filePath.split("/").pop() ?? filePath,
            path: filePath,
            kind: "file",
            content: `content:${filePath}`,
            isBinary: false,
            mimeType: "text/markdown",
            size: 12,
            truncated: false,
            updatedAt: "2026-12-28T10:00:00.000Z",
            description: null,
            editable: true,
            isCore: filePath === "SOUL.md",
          });
        }
        if (url === "/api/system-files/content" && method === "PUT") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            path: string;
            content: string;
          };
          if (body.path === "notes/a.md" && body.content === "hold") {
            return slowSave.promise;
          }
          if (body.path === "notes/created.md") {
            folderFiles = [...folderFiles, { name: "created.md", kind: "file", size: 0 }];
          }
          return jsonResponse({
            name: body.path.split("/").pop() ?? body.path,
            path: body.path,
            kind: "file",
            content: body.content,
            isBinary: false,
            mimeType: "text/markdown",
            size: body.content.length,
            truncated: false,
            updatedAt: "2026-12-28T10:01:00.000Z",
            description: null,
            editable: true,
            isCore: false,
          });
        }
        if (url.startsWith("/api/sandbox/files?") && method === "DELETE") {
          const parsed = new URL(url, "http://localhost");
          const target = parsed.searchParams.get("path") ?? "";
          deleted.push(target);
          folderFiles = folderFiles.filter((f) => `notes/${f.name}` !== target);
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 404);
      }),
    );

    const { result, unmount } = renderHook(() => useSystemFiles(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.entries.map((e) => e.name)).toEqual(["notes", "SOUL.md"]);

    // Stale-request guard: slow.md resolves AFTER fast.md and must not overwrite it.
    let slowPromise!: Promise<boolean>;
    act(() => {
      slowPromise = result.current.openPath("slow.md");
    });
    await act(async () => {
      const ok = await result.current.openPath("SOUL.md");
      expect(ok).toBe(true);
    });
    slowOpen.resolve(
      jsonResponse({
        name: "slow.md",
        path: "slow.md",
        kind: "file",
        content: "STALE",
        isBinary: false,
        mimeType: "text/markdown",
        size: 5,
        truncated: false,
        updatedAt: null,
        description: null,
        editable: true,
        isCore: false,
      }),
    );
    await act(async () => {
      expect(await slowPromise).toBe(false);
    });
    expect(result.current.document?.path).toBe("SOUL.md");

    // Core file cannot be removed.
    await act(async () => {
      expect(await result.current.remove()).toBe(false);
      expect(
        await result.current.removeEntry({
          name: "SOUL.md",
          path: "SOUL.md",
          kind: "file",
          isCore: true,
        }),
      ).toBe(false);
      expect(
        await result.current.removeEntry({
          name: "notes",
          path: "notes",
          kind: "directory",
          isCore: false,
        }),
      ).toBe(false);
    });
    expect(deleted).toEqual([]);

    // Navigate into subfolder, create file, edit & revert, then delete file.
    await act(async () => {
      await result.current.openFolder(result.current.entries[0]!);
    });
    await waitFor(() => expect(result.current.folderPath).toBe("notes"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      expect(await result.current.createFile("bad/name.md")).toBe(false);
    });
    expect(result.current.error).toBeTruthy();

    await act(async () => {
      expect(await result.current.createFile("created.md")).toBe(true);
    });
    expect(result.current.document?.path).toBe("notes/created.md");

    act(() => {
      result.current.setDraft("temporary change");
    });
    expect(result.current.dirty).toBe(true);
    act(() => {
      result.current.revert();
    });
    expect(result.current.draft).toBe("");
    expect(result.current.dirty).toBe(false);

    // Switching files mid-save must reset saving so subsequent saves aren't wedged.
    await act(async () => {
      await result.current.openPath("notes/a.md");
    });
    act(() => {
      result.current.setDraft("hold");
    });
    let savePromise!: Promise<boolean>;
    act(() => {
      savePromise = result.current.save();
    });
    expect(result.current.saving).toBe(true);
    await act(async () => {
      await result.current.openPath("notes/created.md");
    });
    slowSave.resolve(
      jsonResponse({
        name: "a.md",
        path: "notes/a.md",
        kind: "file",
        content: "hold",
        isBinary: false,
        mimeType: "text/markdown",
        size: 4,
        truncated: false,
        updatedAt: null,
        description: null,
        editable: true,
        isCore: false,
      }),
    );
    await act(async () => {
      expect(await savePromise).toBe(false);
    });
    expect(result.current.saving).toBe(false);

    await act(async () => {
      expect(await result.current.remove()).toBe(true);
    });
    expect(deleted).toEqual(["notes/created.md"]);

    await act(async () => {
      await result.current.browseUp();
    });
    await waitFor(() => expect(result.current.folderPath).toBe("."));

    unmount();
  });
});

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function usageOverviewFixture(exceeded = false): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 12,
      maxCostPerRunUsd: 0.5,
      dailyBudgetUsd: 2,
      monthlyBudgetUsd: 20,
    },
    today: {
      date: "2026-12-28",
      costUsd: exceeded ? 2.5 : 0.4,
      limitUsd: 2,
      ratio: exceeded ? 1.25 : 0.2,
      exceeded,
      calls: 4,
      inputTokens: 1200,
      outputTokens: 400,
    },
    month: {
      month: "2026-12",
      costUsd: exceeded ? 25 : 4.2,
      limitUsd: 20,
      ratio: exceeded ? 1.25 : 0.21,
      exceeded,
      calls: 19,
      inputTokens: 8200,
      outputTokens: 2100,
    },
    totals: {
      calls: 19,
      inputTokens: 8200,
      outputTokens: 2100,
      costUsd: exceeded ? 25 : 4.2,
    },
    byDay: [
      {
        date: "2026-12-28",
        calls: 4,
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: exceeded ? 2.5 : 0.4,
      },
    ],
    byModel: [
      {
        provider: "openai",
        model: "gpt-4o",
        calls: 4,
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: exceeded ? 2.5 : 0.4,
      },
    ],
    byThread: [
      {
        threadId: "main",
        threadTitle: "Main Chat",
        calls: 4,
        inputTokens: 1200,
        outputTokens: 400,
        costUsd: exceeded ? 2.5 : 0.4,
      },
    ],
  };
}

function GeneralSettingsHarness({
  onSetTheme,
  onSetAccent,
}: {
  onSetTheme: (theme: Theme) => void;
  onSetAccent: (accent: AccentColor) => void;
}) {
  const [theme, setTheme] = useState<Theme>("light");
  const [accent, setAccent] = useState<AccentColor>("blue");
  return (
    <GeneralSettingsPanel
      theme={theme}
      onSetTheme={(next) => {
        setTheme(next);
        onSetTheme(next);
      }}
      accent={accent}
      onSetAccent={(next) => {
        setAccent(next);
        onSetAccent(next);
      }}
    />
  );
}

describe("Slice 4: GeneralSettingsPanel shadcn/ui overhaul", () => {
  it("renders zero CJK in English, submits budget form with spinner, switches language/theme/accent, and jumps to passkeys", async () => {
    const saveDeferred = deferred<Response>();
    const requests: Array<{ method: string; url: string; body?: string }> = [];
    const onSetTheme = vi.fn();
    const onSetAccent = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        requests.push({ method, url, body });
        if (url === "/api/usage/overview") {
          return jsonResponse(usageOverviewFixture(false));
        }
        if (url === "/api/usage/budgets" && method === "PUT") {
          return saveDeferred.promise;
        }
        if (url === "/api/assistant/profile" && method === "PATCH") {
          return jsonResponse({ profile: { locale: "zh-CN" } });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({ timezone: "UTC" });
        }
        if (url === "/api/settings/search") {
          return jsonResponse({
            provider: "duckduckgo",
            searxngUrl: null,
            endpoint: null,
            configured: true,
            hasApiKey: false,
            apiKeyMasked: null,
            keys: {
              tavily: { configured: false, apiKeyMasked: null },
              brave: { configured: false, apiKeyMasked: null },
            },
          });
        }
        if (url === "/api/auth/passkeys") {
          return jsonResponse({ passkeys: [] });
        }
        return jsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <GeneralSettingsHarness
          onSetTheme={onSetTheme}
          onSetAccent={onSetAccent}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-general-panel");
    await screen.findByTestId("usage-budget-today");
    await waitFor(() =>
      expect(screen.getByTestId("owner-timezone-current").textContent?.trim()).toBe("UTC"),
    );

    expect(panel.textContent).not.toMatch(CJK_RE);
    expect(screen.getByTestId("usage-budget-today").getAttribute("data-exceeded")).toBe("false");
    expect(screen.getByTestId("usage-budget-month").getAttribute("data-exceeded")).toBe("false");
    expect(screen.queryByTestId("usage-budget-form")).toBeNull();

    // Drill into budgets subview and submit budget form with spinner.
    fireEvent.click(screen.getByTestId("general-open-budgets"));
    await screen.findByTestId("usage-budget-form");
    expect(screen.getByTestId("usage-dashboard")).toBeTruthy();
    expect(screen.getByTestId("usage-by-day-row").getAttribute("data-date")).toBe("2026-12-28");
    expect(screen.getByTestId("usage-by-model-row").getAttribute("data-model")).toBe("openai/gpt-4o");
    expect(screen.getByTestId("usage-by-thread")).toBeTruthy();
    expect(screen.getByTestId("usage-by-thread-row")).toBeTruthy();

    // Verify all 4 FormField budget inputs are label-associated.
    const maxSteps = screen.getByLabelText("Max steps per Run");
    expect(maxSteps.getAttribute("data-testid")).toBe("budget-max-steps");
    expect(screen.getByLabelText("Max cost per Run (USD)").getAttribute("data-testid")).toBe("budget-max-cost-run");
    expect(screen.getByLabelText("Daily budget (USD)").getAttribute("data-testid")).toBe("budget-daily");
    expect(screen.getByLabelText("Monthly budget (USD)").getAttribute("data-testid")).toBe("budget-monthly");

    // Submit budget form and verify aria-busy + Spinner while in flight.
    fireEvent.change(maxSteps, { target: { value: "16" } });
    fireEvent.click(screen.getByTestId("budget-save"));
    const saveButton = screen.getByTestId("budget-save");
    await waitFor(() => expect(saveButton.getAttribute("aria-busy")).toBe("true"));
    expect(saveButton.querySelector("svg.animate-spin")).toBeTruthy();

    saveDeferred.resolve(
      jsonResponse({
        budget: {
          maxStepsPerRun: 16,
          maxCostPerRunUsd: 0.5,
          dailyBudgetUsd: 2,
          monthlyBudgetUsd: 20,
        },
      }),
    );
    const notice = await screen.findByTestId("usage-notice");
    expect(notice.textContent).toContain("Budget thresholds saved.");
    expect(
      requests.some(
        (r) =>
          r.method === "PUT" &&
          r.url === "/api/usage/budgets" &&
          r.body?.includes('"maxStepsPerRun":16'),
      ),
    ).toBe(true);

    // Return to root and drill into Passkeys subview.
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("general-owner-account-jump");
    fireEvent.click(screen.getByTestId("general-owner-account-jump"));
    expect(await screen.findByTestId("passkey-settings-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("settings-theme-dark");

    // Theme & Accent controls fire callbacks.
    fireEvent.click(screen.getByTestId("settings-theme-dark"));
    expect(onSetTheme).toHaveBeenCalledWith("dark");
    fireEvent.click(screen.getByTestId("settings-theme-system"));
    expect(onSetTheme).toHaveBeenCalledWith("system");
    fireEvent.click(screen.getByTestId("settings-theme-light"));
    expect(onSetTheme).toHaveBeenCalledWith("light");
    const swatch = panel.querySelector('[data-testid^="accent-"]') as HTMLElement | null;
    expect(swatch).toBeTruthy();
    fireEvent.click(swatch!);
    expect(onSetAccent).toHaveBeenCalledTimes(1);

    // Language SegmentedControl switches to zh-CN and updates chrome.
    const enBtn = screen.getByTestId("settings-language-en");
    const zhBtn = screen.getByTestId("settings-language-zh");
    expect(enBtn.closest('[role="tablist"]')).toBeTruthy();
    expect(enBtn.getAttribute("aria-pressed")).toBe("true");
    expect(enBtn.getAttribute("aria-selected")).toBe("true");
    expect(zhBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(zhBtn);
    await waitFor(() => expect(zhBtn.getAttribute("aria-pressed")).toBe("true"));
    expect(panel.textContent).toContain("用量");
    expect(panel.textContent).toContain("管理预算与用量明细");
    expect(panel.textContent).toContain("语言");
    expect(panel.textContent).toContain("外观");
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.method === "PATCH" &&
            r.url === "/api/assistant/profile" &&
            r.body?.includes('"locale":"zh-CN"'),
        ),
      ).toBe(true),
    );
  });

  it("renders exceeded budget badges in both en and zh-CN", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/usage/overview") {
          return jsonResponse(usageOverviewFixture(true));
        }
        if (url === "/api/settings/owner") return jsonResponse({ timezone: "UTC" });
        if (url === "/api/settings/search") {
          return jsonResponse({
            provider: "duckduckgo",
            searxngUrl: null,
            endpoint: null,
            configured: true,
            hasApiKey: false,
            apiKeyMasked: null,
            keys: {
              tavily: { configured: false, apiKeyMasked: null },
              brave: { configured: false, apiKeyMasked: null },
            },
          });
        }
        if (url === "/api/auth/passkeys") return jsonResponse({ passkeys: [] });
        return jsonResponse({}, 404);
      }),
    );

    render(
      <LocaleProvider>
        <GeneralSettingsHarness onSetTheme={vi.fn()} onSetAccent={vi.fn()} />
      </LocaleProvider>,
    );

    const today = await screen.findByTestId("usage-budget-today");
    expect(today.getAttribute("data-exceeded")).toBe("true");
    expect(within(today).getByText("Budget exceeded")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-language-zh"));
    await waitFor(() =>
      expect(within(today).getByText("超出预算")).toBeTruthy(),
    );
  });
});
