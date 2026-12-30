import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderStatus } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import {
  useCustomModelProviders,
  type ModelSettingsNotice,
} from "../src/hooks/use-custom-model-providers";
import { CustomProvidersPanel } from "../src/components/settings/custom-providers-panel";
import {
  DevicesPanel,
  HelpPanel,
  LegalPanel,
  WalletPanel,
} from "../src/components/settings/info-panels";
import {
  BrowserSettingsPanel,
  VaultSettingsPanel,
} from "../src/components/settings/settings-panels";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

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

const CUSTOM_PROVIDER: ProviderStatus = {
  id: "custom_1",
  kind: "custom",
  label: "My Gateway",
  protocol: "openai-compatible",
  baseUrl: "https://gateway.example.com/v1",
  configured: true,
  keyMasked: "sk-***",
  headerNames: ["X-Api-Key", "X-Trace"],
  updatedAt: "2026-12-28T10:00:00.000Z",
  models: ["gpt-4o"],
  defaultModel: "gpt-4o",
  supportsEmbedding: false,
};

function CustomProvidersHarness({
  initialProviders,
}: {
  initialProviders: ProviderStatus[];
}) {
  const [, setNotice] = useState<ModelSettingsNotice>(null);
  const [providers] = useState<ProviderStatus[]>(initialProviders);
  const controller = useCustomModelProviders({
    load: async () => true,
    setNotice,
  });
  return (
    <CustomProvidersPanel
      customProviders={providers}
      editingProviderId={controller.editingProviderId}
      customName={controller.customName}
      setCustomName={controller.setCustomName}
      customProtocol={controller.customProtocol}
      setCustomProtocol={controller.setCustomProtocol}
      customBaseUrl={controller.customBaseUrl}
      setCustomBaseUrl={controller.setCustomBaseUrl}
      customApiKey={controller.customApiKey}
      setCustomApiKey={controller.setCustomApiKey}
      customHeaders={controller.customHeaders}
      setCustomHeaders={controller.setCustomHeaders}
      editingHeaderNames={controller.editingHeaderNames}
      clearCustomHeaders={controller.clearCustomHeaders}
      setClearCustomHeaders={controller.setClearCustomHeaders}
      customBusy={controller.customBusy}
      modelDrafts={controller.modelDrafts}
      setModelDrafts={controller.setModelDrafts}
      resetCustomForm={controller.resetCustomForm}
      beginEditCustom={controller.beginEditCustom}
      handleCustomSubmit={controller.handleCustomSubmit}
      handleCustomTest={controller.handleCustomTest}
      handleCustomFetchModels={controller.handleCustomFetchModels}
      handleCustomDelete={controller.handleCustomDelete}
      handleAddModel={controller.handleAddModel}
      handleRemoveModel={controller.handleRemoveModel}
    />
  );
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

describe("Ticket 04 v15 CustomProvidersPanel decomposition", () => {
  it("creates providers with busy spinner, preserves/clears/replaces Vault headers, cancels edit, and runs card actions with zero CJK", async () => {
    const requests: Array<{ method: string; url: string; body: unknown }> = [];
    const pendingCreate = deferred<Response>();
    const pendingTest = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        const body =
          typeof init.body === "string" ? JSON.parse(init.body) : null;
        requests.push({ method, url, body });

        if (url === "/api/settings/models/providers" && method === "POST") {
          return pendingCreate.promise;
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}` &&
          method === "PUT"
        ) {
          return Promise.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }));
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/test` &&
          method === "POST"
        ) {
          return pendingTest.promise;
        }
        if (
          url ===
            `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/models/fetch` &&
          method === "POST"
        ) {
          return Promise.resolve(
            jsonResponse({ provider: CUSTOM_PROVIDER, models: ["gpt-4o"] }),
          );
        }
        if (
          url ===
            `/api/settings/models/providers/${CUSTOM_PROVIDER.id}/models` &&
          (method === "POST" || method === "DELETE")
        ) {
          return Promise.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }));
        }
        if (
          url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}` &&
          method === "DELETE"
        ) {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(
          jsonResponse({ error: { message: "not found" } }, 404),
        );
      }),
    );

    const { container } = render(
      <LocaleProvider>
        <CustomProvidersHarness initialProviders={[CUSTOM_PROVIDER]} />
      </LocaleProvider>,
    );

    expect(container.textContent ?? "").not.toMatch(CJK_RE);
    expect(screen.queryByTestId("custom-provider-form")).toBeNull();

    // 1. Open Add subpage & create provider with busy aria-busy + Spinner
    fireEvent.click(screen.getByTestId("custom-provider-open-add"));
    const form = await screen.findByTestId("custom-provider-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    expect(form.getAttribute("aria-busy")).toBe("false");

    fireEvent.change(screen.getByTestId("custom-provider-name"), {
      target: { value: "New Proxy" },
    });
    fireEvent.change(screen.getByTestId("custom-provider-protocol"), {
      target: { value: "anthropic-compatible" },
    });
    fireEvent.change(screen.getByTestId("custom-provider-base-url"), {
      target: { value: "https://proxy.example.com/v1" },
    });
    fireEvent.change(screen.getByTestId("custom-provider-api-key"), {
      target: { value: "sk-new-secret" },
    });
    fireEvent.change(screen.getByTestId("custom-provider-headers"), {
      target: { value: "X-Custom: abc" },
    });
    fireEvent.submit(form);

    const submitBtn = screen.getByTestId("custom-provider-submit");
    await waitFor(() => expect(form.getAttribute("aria-busy")).toBe("true"));
    expect(submitBtn.getAttribute("aria-busy")).toBe("true");
    expect(submitBtn.hasAttribute("disabled")).toBe(true);
    expect(
      submitBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    pendingCreate.resolve(jsonResponse({ provider: CUSTOM_PROVIDER }, 201));
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-form")).toBeNull(),
    );
    expect(requests[0]).toEqual({
      method: "POST",
      url: "/api/settings/models/providers",
      body: {
        name: "New Proxy",
        protocol: "anthropic-compatible",
        baseUrl: "https://proxy.example.com/v1",
        apiKey: "sk-new-secret",
        headers: { "X-Custom": "abc" },
      },
    });

    // 2. Edit -> cancel returns to list and resets form
    const card = screen.getByTestId("custom-provider-card");
    expect(card.getAttribute("data-provider-id")).toBe("custom_1");
    expect(card.getAttribute("data-configured")).toBe("true");
    expect(within(card).getByTestId("custom-provider-mask").textContent).toContain(
      "X-Api-Key, X-Trace",
    );

    fireEvent.click(within(card).getByTestId("custom-provider-edit"));
    expect(screen.getByTestId("custom-provider-form").getAttribute("data-editing")).toBe("true");
    expect(
      await screen.findByText(
        /Saved Vault headers: X-Api-Key, X-Trace — leave blank to keep them\./,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId("custom-provider-edit-cancel"));
    expect(screen.queryByTestId("custom-provider-form")).toBeNull();

    // 3. Edit -> blank header rename preserves headers and closes back to list
    fireEvent.click(within(screen.getByTestId("custom-provider-card")).getByTestId("custom-provider-edit"));
    fireEvent.change(screen.getByTestId("custom-provider-name"), {
      target: { value: "Renamed" },
    });
    fireEvent.submit(screen.getByTestId("custom-provider-form"));
    await waitFor(() =>
      expect(requests.filter((r) => r.method === "PUT")).toHaveLength(1),
    );
    const put1 = requests.filter((r) => r.method === "PUT")[0]!;
    expect(put1.body).not.toHaveProperty("headers");
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-form")).toBeNull(),
    );

    // 4. Edit -> clear checkbox sends headers: null and closes back to list
    fireEvent.click(within(screen.getByTestId("custom-provider-card")).getByTestId("custom-provider-edit"));
    const clearBox = await screen.findByTestId("custom-provider-clear-headers");
    fireEvent.click(clearBox);
    await waitFor(() =>
      expect(clearBox.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.submit(screen.getByTestId("custom-provider-form"));
    await waitFor(() =>
      expect(requests.filter((r) => r.method === "PUT")).toHaveLength(2),
    );
    const put2 = requests.filter((r) => r.method === "PUT")[1]!;
    expect(put2.body).toMatchObject({ headers: null });
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-form")).toBeNull(),
    );

    // 5. Edit -> typing new header unchecks & disables clear checkbox and sends map
    fireEvent.click(within(screen.getByTestId("custom-provider-card")).getByTestId("custom-provider-edit"));
    const clearBox2 = await screen.findByTestId("custom-provider-clear-headers");
    fireEvent.click(clearBox2);
    await waitFor(() =>
      expect(clearBox2.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("custom-provider-headers"), {
      target: { value: "X-Replaced: 42" },
    });
    await waitFor(() => {
      expect(clearBox2.getAttribute("aria-checked")).toBe("false");
      expect(clearBox2.hasAttribute("disabled")).toBe(true);
    });
    fireEvent.submit(screen.getByTestId("custom-provider-form"));
    await waitFor(() =>
      expect(requests.filter((r) => r.method === "PUT")).toHaveLength(3),
    );
    const put3 = requests.filter((r) => r.method === "PUT")[2]!;
    expect(put3.body).toMatchObject({ headers: { "X-Replaced": "42" } });
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-form")).toBeNull(),
    );

    // 6. Card actions: test (with busy spinner), fetch models, add/remove model, delete
    const listCard = screen.getByTestId("custom-provider-card");
    const testBtn = within(listCard).getByTestId("custom-provider-test");
    fireEvent.click(testBtn);
    await waitFor(() => expect(testBtn.getAttribute("aria-busy")).toBe("true"));
    expect(
      testBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");
    pendingTest.resolve(jsonResponse({ ok: true, model: "gpt-4o" }));
    await waitFor(() => expect(testBtn.getAttribute("aria-busy")).toBe("false"));

    fireEvent.click(within(listCard).getByTestId("custom-provider-fetch-models"));
    await waitFor(() =>
      expect(requests.some((r) => r.url.endsWith("/models/fetch"))).toBe(true),
    );
    await waitFor(() =>
      expect(
        within(listCard)
          .getByTestId("custom-provider-model-input")
          .hasAttribute("disabled"),
      ).toBe(false),
    );

    fireEvent.change(within(listCard).getByTestId("custom-provider-model-input"), {
      target: { value: "gpt-4.1" },
    });
    const addModelBtn = within(listCard).getByTestId("custom-provider-model-add");
    await waitFor(() => expect(addModelBtn.hasAttribute("disabled")).toBe(false));
    fireEvent.click(addModelBtn);
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.method === "POST" &&
            r.url.endsWith("/models") &&
            (r.body as { model?: string })?.model === "gpt-4.1",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        within(listCard)
          .getByTestId("custom-provider-model-remove")
          .hasAttribute("disabled"),
      ).toBe(false),
    );

    const modelBadge = within(listCard).getByTestId("custom-provider-model");
    expect(modelBadge.textContent).toContain("gpt-4o");
    fireEvent.click(within(listCard).getByTestId("custom-provider-model-remove"));
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.method === "DELETE" &&
            r.url.endsWith("/models") &&
            (r.body as { model?: string })?.model === "gpt-4o",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        within(listCard)
          .getByTestId("custom-provider-delete")
          .hasAttribute("disabled"),
      ).toBe(false),
    );

    fireEvent.click(within(listCard).getByTestId("custom-provider-delete"));
    await waitFor(() =>
      expect(
        requests.some(
          (r) =>
            r.method === "DELETE" &&
            r.url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}`,
        ),
      ).toBe(true),
    );
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
  });
});

describe("Ticket 04 v15 info-panels decomposition", () => {
  it("renders DevicesPanel sessions with busy revoke spinner and removes revoked session", async () => {
    const pendingRevoke = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/auth/sessions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              sessions: [
                {
                  id: "s-cur",
                  createdAt: "2026-12-28T10:00:00.000Z",
                  lastSeenAt: "2026-12-28T11:00:00.000Z",
                  expiresAt: "2027-01-28T10:00:00.000Z",
                  current: true,
                  userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
                },
                {
                  id: "s-other",
                  createdAt: "2026-12-27T10:00:00.000Z",
                  lastSeenAt: "2026-12-28T09:00:00.000Z",
                  expiresAt: "2027-01-27T10:00:00.000Z",
                  current: false,
                  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
                },
              ],
            }),
          );
        }
        if (url === "/api/auth/sessions/s-other" && method === "DELETE") {
          return pendingRevoke.promise;
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { container } = render(
      <LocaleProvider>
        <DevicesPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getAllByTestId("session-row")).toHaveLength(2),
    );
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
    const rows = screen.getAllByTestId("session-row");
    expect(rows[0]?.getAttribute("data-current")).toBe("true");
    expect(rows[0]?.textContent).toContain("Current device");
    expect(rows[0]?.textContent).toContain("Chrome · Linux");
    expect(rows[1]?.getAttribute("data-current")).toBe("false");
    expect(rows[1]?.textContent).toContain("Safari · macOS");

    fireEvent.click(rows[1]!);
    const revokeBtn = await screen.findByTestId("session-revoke");
    fireEvent.click(revokeBtn);
    await waitFor(() =>
      expect(revokeBtn.getAttribute("aria-busy")).toBe("true"),
    );
    expect(
      revokeBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    pendingRevoke.resolve(new Response(null, { status: 204 }));
    await waitFor(() =>
      expect(screen.getAllByTestId("session-row")).toHaveLength(1),
    );
  });

  it("renders WalletPanel within-budget and exceeded states and triggers onOpenUsage", async () => {
    const onOpenUsage = vi.fn();
    let exceeded = false;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/usage/overview") {
          return Promise.resolve(
            jsonResponse({
              month: {
                costUsd: exceeded ? 120.25 : 12.5,
                limitUsd: 100,
                ratio: exceeded ? 1.2 : 0.125,
                exceeded,
              },
              today: {
                costUsd: 0.0025,
                limitUsd: 10,
                ratio: 0.00025,
                exceeded: false,
              },
              totals: { calls: 42, inputTokens: 1000, outputTokens: 500 },
              byModel: [],
              byThread: [],
              daily: [],
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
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
    fireEvent.click(screen.getByTestId("wallet-open-usage"));
    expect(onOpenUsage).toHaveBeenCalledTimes(1);
    unmount();

    exceeded = true;
    render(
      <LocaleProvider>
        <WalletPanel onOpenUsage={onOpenUsage} />
      </LocaleProvider>,
    );
    const exceededSpend = await screen.findByTestId("wallet-month-spend");
    expect(exceededSpend.textContent).toContain("Budget exceeded");
  });

  it("handles HelpPanel diagnostics copy/modal and LegalPanel policy modals/links", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        if (String(input) === "/api/system/overview") {
          return Promise.resolve(
            jsonResponse({
              service: "muse-control",
              version: "1.5.0",
              owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
              vault: { unlocked: true, algorithm: "aes-256-gcm" },
              sandbox: { status: "online", version: "0.9", latencyMs: 5 },
              assistant: {
                status: "connected",
                profile: {
                  name: "Muse",
                  locale: "en",
                  avatar: { kind: "preset", preset: "phoenix", url: null },
                  updatedAt: "2026-01-01T00:00:00.000Z",
                },
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const { unmount } = render(
      <LocaleProvider>
        <HelpPanel />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("help-copy-diagnostics").textContent).toContain(
        "1.5.0",
      ),
    );
    fireEvent.click(screen.getByTestId("help-copy-diagnostics"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain('"version": "1.5.0"');
    expect(await screen.findByTestId("help-notice")).toBeTruthy();

    fireEvent.click(screen.getByTestId("help-security-architecture"));
    const archModal = screen.getByTestId("settings-info-modal");
    expect(archModal.textContent).toContain("Control Plane");
    fireEvent.click(within(archModal).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("settings-info-modal")).toBeNull();
    unmount();

    const { container } = render(
      <LocaleProvider>
        <LegalPanel />
      </LocaleProvider>,
    );
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
    fireEvent.click(screen.getByTestId("legal-row-muse-privacy"));
    expect(screen.getByTestId("settings-info-modal").textContent).toContain(
      "SQLite database",
    );
    fireEvent.click(
      within(screen.getByTestId("settings-info-modal")).getByRole("button", {
        name: "Close",
      }),
    );
    expect(screen.queryByTestId("settings-info-modal")).toBeNull();

    fireEvent.click(screen.getByTestId("legal-row-terms"));
    expect(screen.getByTestId("settings-info-modal").textContent).toContain(
      "self-hosted software",
    );
    expect(screen.getByTestId("legal-docs-link").getAttribute("target")).toBe(
      "_blank",
    );
  });
});

describe("Ticket 04 v15 settings-panels decomposition", () => {
  it("handles BrowserSettingsPanel unavailability, permission updates, open event, and cookie clearing", async () => {
    const onOpenBrowser = vi.fn();
    window.addEventListener("muse-open-browser", onOpenBrowser);
    const calls: Array<{ method: string; url: string; body: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        const body =
          typeof init.body === "string" ? JSON.parse(init.body) : null;
        calls.push({ method, url, body });

        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              permissions: {
                visit: "allow",
                form: "ask",
                download: "ask",
                upload: "ask",
                credentials: "deny",
              },
            }),
          );
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          return Promise.resolve(
            jsonResponse({
              permissions: {
                visit: "allow",
                form: "allow",
                download: "ask",
                upload: "ask",
                credentials: "deny",
              },
            }),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return Promise.resolve(
            jsonResponse({
              browser: {
                available: false,
                availability: "missing_binary",
                detail: "Chromium not installed",
                activeRunId: null,
                activeThreadId: null,
                url: "",
                title: "",
                takeoverActive: false,
                tabs: [],
              },
            }),
          );
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          return Promise.resolve(jsonResponse({ cleared: true }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    try {
      const { container } = render(
        <LocaleProvider>
          <BrowserSettingsPanel />
        </LocaleProvider>,
      );

      expect(await screen.findByTestId("settings-browser-availability")).toBeTruthy();
      expect(container.textContent ?? "").not.toMatch(CJK_RE);

      fireEvent.click(screen.getByTestId("settings-open-browser"));
      expect(onOpenBrowser).toHaveBeenCalledTimes(1);

      const formSelect = screen.getByTestId("browser-permission-form");
      await waitFor(() =>
        expect(formSelect.hasAttribute("disabled")).toBe(false),
      );
      fireEvent.change(formSelect, { target: { value: "allow" } });
      await waitFor(() =>
        expect(
          calls.some(
            (c) =>
              c.method === "PUT" &&
              c.url === "/api/settings/browser-permissions",
          ),
        ).toBe(true),
      );

      fireEvent.click(screen.getByTestId("browser-clear-cookies"));
      const confirmBar = await screen.findByTestId(
        "browser-clear-cookies-confirm",
      );
      fireEvent.click(
        within(confirmBar).getByRole("button", { name: "Cancel" }),
      );
      expect(screen.queryByTestId("browser-clear-cookies-confirm")).toBeNull();

      fireEvent.click(screen.getByTestId("browser-clear-cookies"));
      const confirmBar2 = await screen.findByTestId(
        "browser-clear-cookies-confirm",
      );
      fireEvent.click(
        within(confirmBar2).getByRole("button", { name: "Clear cookies" }),
      );
      await waitFor(() =>
        expect(
          calls.some(
            (c) =>
              c.method === "POST" && c.url === "/api/browser/clear-cookies",
          ),
        ).toBe(true),
      );
    } finally {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
    }
  });

  it("renders VaultSettingsPanel stored credentials and Stand-in Token lifecycle", async () => {
    const pendingCreate = deferred<Response>();
    const deletedIds: string[] = [];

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
                  kind: "builtin",
                  label: "OpenAI",
                  configured: true,
                  keyMasked: "sk-…1234",
                  headerNames: [],
                  models: ["gpt-4o"],
                  defaultModel: "gpt-4o",
                  supportsEmbedding: true,
                  updatedAt: "2026-12-28T00:00:00.000Z",
                },
              ],
              routes: {},
            }),
          );
        }
        if (url === "/api/connectors") {
          return Promise.resolve(
            jsonResponse({
              connectors: [{ id: "google-workspace", configured: true }],
            }),
          );
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(
            jsonResponse({
              servers: [
                {
                  id: "mcp-1",
                  name: "Docs",
                  headerNames: ["Authorization"],
                  envNames: ["API_KEY"],
                },
              ],
            }),
          );
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          return pendingCreate.promise;
        }
        if (
          url.startsWith("/api/sentinel/standin-tokens/") &&
          method === "DELETE"
        ) {
          deletedIds.push(url.split("/").pop() ?? "");
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ credentials: [] }));
      }),
    );

    const { container } = render(
      <LocaleProvider>
        <VaultSettingsPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("vault-panel").textContent).toContain("sk-…1234"),
    );
    expect(screen.getByTestId("vault-panel").textContent).toContain(
      "AES-256-GCM",
    );
    expect(screen.getByTestId("vault-panel").textContent).toContain(
      "Google Workspace",
    );
    expect(screen.getByTestId("vault-panel").textContent).toContain(
      "2 Vault secrets",
    );
    expect(container.textContent ?? "").not.toMatch(CJK_RE);
    expect(screen.queryByTestId("standin-token-form")).toBeNull();

    fireEvent.click(screen.getByTestId("standin-open-add"));
    fireEvent.change(await screen.findByTestId("standin-label-input"), {
      target: { value: "GitHub PAT" },
    });
    fireEvent.change(screen.getByTestId("standin-hosts-input"), {
      target: { value: "api.github.com" },
    });
    fireEvent.change(screen.getByTestId("standin-scope-input"), {
      target: { value: "vault" },
    });
    fireEvent.change(screen.getByTestId("standin-name-input"), {
      target: { value: "github_pat" },
    });
    fireEvent.submit(screen.getByTestId("standin-token-form"));

    const submitBtn = screen.getByTestId("standin-submit");
    await waitFor(() =>
      expect(submitBtn.getAttribute("aria-busy")).toBe("true"),
    );
    expect(
      submitBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    pendingCreate.resolve(
      jsonResponse({
        standInToken: {
          id: "st-99",
          label: "GitHub PAT",
          tokenPrefix: "muse_st_xyz",
          allowedHosts: ["api.github.com"],
          allowedMethods: null,
          vaultScope: "vault",
          vaultName: "github_pat",
          createdAt: "2026-12-28T00:00:00.000Z",
          token: "muse_st_xyz_secret",
        },
      }),
    );

    const row = await screen.findByTestId("standin-token-row");
    expect(row.textContent).toContain("GitHub PAT");
    fireEvent.click(within(row).getByTestId("standin-delete"));
    await waitFor(() =>
      expect(screen.queryByTestId("standin-token-row")).toBeNull(),
    );
    expect(deletedIds).toEqual(["st-99"]);
  });
});
