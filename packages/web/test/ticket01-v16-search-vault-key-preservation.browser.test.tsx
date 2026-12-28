import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchSettingsResponse } from "@muse/shared";
import { OwnerTimezoneCard } from "../src/components/settings/owner-timezone-card";
import { SearchSettingsCard } from "../src/components/settings/search-settings-card";
import { useSearchSettings } from "../src/hooks/use-search-settings";
import { LocaleProvider } from "../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeSettings(
  overrides: Partial<SearchSettingsResponse> = {},
): SearchSettingsResponse {
  return {
    provider: "tavily",
    searxngUrl: null,
    endpoint: null,
    configured: true,
    hasApiKey: true,
    apiKeyMasked: "••••••••1234",
    keys: {
      tavily: { configured: true, apiKeyMasked: "••••••••1234" },
      brave: { configured: false, apiKeyMasked: null },
    },
    ...overrides,
  };
}

function ControlledSearchHarness({
  settings = makeSettings(),
  saving = false,
  testing = false,
}: {
  settings?: SearchSettingsResponse;
  saving?: boolean;
  testing?: boolean;
}) {
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);

  return (
    <SearchSettingsCard
      settings={settings}
      keysStatus={settings.keys}
      provider={settings.provider}
      searxngUrl={settings.searxngUrl ?? ""}
      apiKeyDraft={apiKeyDraft}
      clearApiKey={clearApiKey}
      loading={false}
      saving={saving}
      testing={testing}
      notice={null}
      onProviderChange={() => undefined}
      onSearxngUrlChange={() => undefined}
      onApiKeyDraftChange={(next) => {
        setApiKeyDraft(next);
        if (next.trim().length > 0) setClearApiKey(false);
      }}
      onClearApiKeyChange={setClearApiKey}
      onSave={() => undefined}
      onTest={() => undefined}
    />
  );
}

function LiveSearchHarness() {
  const search = useSearchSettings();
  return (
    <SearchSettingsCard
      settings={search.settings}
      keysStatus={search.keysStatus}
      provider={search.provider}
      searxngUrl={search.searxngUrl}
      apiKeyDraft={search.apiKeyDraft}
      clearApiKey={search.clearApiKey}
      loading={search.loading}
      saving={search.saving}
      testing={search.testing}
      notice={search.notice}
      onProviderChange={search.setProvider}
      onSearxngUrlChange={search.setSearxngUrl}
      onApiKeyDraftChange={search.setApiKeyDraft}
      onClearApiKeyChange={search.setClearApiKey}
      onSave={() => void search.save()}
      onTest={() => void search.testConnection()}
    />
  );
}

describe("Ticket 01 v16 SearchSettingsCard Vault key checkbox, i18n, and icon hygiene", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("hides clear checkbox when unconfigured and disables it while typing a replacement key", () => {
    const unconfigured = makeSettings({
      configured: false,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: {
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: false, apiKeyMasked: null },
      },
    });
    const first = render(
      <LocaleProvider>
        <ControlledSearchHarness settings={unconfigured} />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("search-clear-api-key")).toBeNull();
    first.unmount();

    render(
      <LocaleProvider>
        <ControlledSearchHarness />
      </LocaleProvider>,
    );
    const card = screen.getByTestId("search-settings-card");
    expect(card.textContent).toContain("••••••••1234");
    expect(card.textContent).toContain("Clear saved API key");
    expect(
      screen.getByTestId("search-api-key").getAttribute("placeholder"),
    ).toBe("Leave blank to keep the stored key");

    const checkbox = screen.getByTestId("search-clear-api-key");
    expect(checkbox.getAttribute("role")).toBe("checkbox");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");

    fireEvent.change(screen.getByTestId("search-api-key"), {
      target: { value: "tvly-replacement" },
    });
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect((checkbox as HTMLButtonElement).disabled).toBe(true);
    expect(
      checkbox.closest("[data-orientation='horizontal']")?.getAttribute("data-disabled"),
    ).toBe("true");

    fireEvent.change(screen.getByTestId("search-api-key"), {
      target: { value: "" },
    });
    expect((checkbox as HTMLButtonElement).disabled).toBe(false);
  });

  it("completes save -> blank preserve -> clear key lifecycle through useSearchSettings", async () => {
    const putBodies: Array<Record<string, unknown>> = [];
    let current = makeSettings({
      provider: "duckduckgo",
      configured: true,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: {
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: false, apiKeyMasked: null },
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/search" && method === "GET") {
          return jsonResponse(current);
        }
        if (url === "/api/settings/search" && method === "PUT") {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          putBodies.push(parsed);
          if (parsed.tavilyApiKey === null) {
            current = makeSettings({
              provider: "tavily",
              configured: false,
              hasApiKey: false,
              apiKeyMasked: null,
              keys: {
                tavily: { configured: false, apiKeyMasked: null },
                brave: { configured: false, apiKeyMasked: null },
              },
            });
          } else if (typeof parsed.tavilyApiKey === "string") {
            current = makeSettings();
          } else {
            current = {
              ...current,
              provider: parsed.provider as SearchSettingsResponse["provider"],
            };
          }
          return jsonResponse(current);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <LiveSearchHarness />
      </LocaleProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("search-provider")).toBeTruthy());

    fireEvent.change(screen.getByTestId("search-provider"), {
      target: { value: "tavily" },
    });
    fireEvent.change(screen.getByTestId("search-api-key"), {
      target: { value: "tvly-secret-1234" },
    });
    fireEvent.click(screen.getByTestId("search-settings-save"));
    await waitFor(() =>
      expect(screen.getByTestId("search-clear-api-key")).toBeTruthy(),
    );
    expect(putBodies[0]).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: "tvly-secret-1234",
    });

    // Blank re-save preserves existing Vault key.
    fireEvent.click(screen.getByTestId("search-settings-save"));
    await waitFor(() => {
      expect(putBodies).toHaveLength(2);
      expect(screen.getByTestId("search-settings-save").getAttribute("aria-busy")).toBe("false");
    });
    expect(putBodies[1]).toEqual({ provider: "tavily", searxngUrl: null });
    expect(putBodies[1]).not.toHaveProperty("tavilyApiKey");

    // Checking clear checkbox and saving deletes the Vault key.
    fireEvent.click(screen.getByTestId("search-clear-api-key"));
    fireEvent.click(screen.getByTestId("search-settings-save"));
    await waitFor(() =>
      expect(screen.queryByTestId("search-clear-api-key")).toBeNull(),
    );
    expect(putBodies[2]).toEqual({
      provider: "tavily",
      searxngUrl: null,
      tavilyApiKey: null,
    });
    expect(screen.getByTestId("search-settings-status").textContent).toContain(
      "Not configured",
    );
  });

  it("applies aria-busy, disabled controls, and data-icon='inline-start' without size-3.5 on button icons", () => {
    const view = render(
      <LocaleProvider>
        <ControlledSearchHarness />
      </LocaleProvider>,
    );
    const saveBtn = screen.getByTestId("search-settings-save");
    const testBtn = screen.getByTestId("search-settings-test");
    expect(saveBtn.getAttribute("aria-busy")).toBe("false");
    expect(testBtn.getAttribute("aria-busy")).toBe("false");
    for (const btn of [saveBtn, testBtn]) {
      const icon = btn.querySelector("svg");
      expect(icon?.getAttribute("data-icon")).toBe("inline-start");
      expect(icon?.getAttribute("class") ?? "").not.toContain("size-3.5");
    }

    view.rerender(
      <LocaleProvider>
        <ControlledSearchHarness saving />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("search-settings-save").getAttribute("aria-busy")).toBe("true");
    expect((screen.getByTestId("search-settings-save") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("search-provider") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByTestId("search-api-key") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByTestId("search-clear-api-key") as HTMLButtonElement).disabled).toBe(true);
    const savingIcon = screen.getByTestId("search-settings-save").querySelector("svg");
    expect(savingIcon?.getAttribute("data-icon")).toBe("inline-start");
    expect(savingIcon?.getAttribute("class") ?? "").not.toContain("size-3.5");

    view.rerender(
      <LocaleProvider>
        <ControlledSearchHarness testing />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("search-settings-test").getAttribute("aria-busy")).toBe("true");
    const testingIcon = screen.getByTestId("search-settings-test").querySelector("svg");
    expect(testingIcon?.getAttribute("data-icon")).toBe("inline-start");
    expect(testingIcon?.getAttribute("class") ?? "").not.toContain("size-3.5");
    view.unmount();

    const tz = render(
      <LocaleProvider>
        <OwnerTimezoneCard
          timezone="Asia/Shanghai"
          timezoneDraft="Asia/Shanghai"
          timezoneOptions={["Asia/Shanghai", "UTC"]}
          loading={false}
          saving={false}
          notice={null}
          onTimezoneDraftChange={() => undefined}
          onSubmit={() => undefined}
        />
      </LocaleProvider>,
    );
    const tzSave = screen.getByTestId("owner-timezone-save");
    expect(tzSave.getAttribute("aria-busy")).toBe("false");
    expect(tzSave.querySelector("svg")?.getAttribute("data-icon")).toBe("inline-start");
    expect(tzSave.querySelector("svg")?.getAttribute("class") ?? "").not.toContain("size-3.5");

    tz.rerender(
      <LocaleProvider>
        <OwnerTimezoneCard
          timezone="Asia/Shanghai"
          timezoneDraft="Asia/Shanghai"
          timezoneOptions={["Asia/Shanghai", "UTC"]}
          loading={false}
          saving
          notice={null}
          onTimezoneDraftChange={() => undefined}
          onSubmit={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("owner-timezone-save").getAttribute("aria-busy")).toBe("true");
    expect((screen.getByTestId("owner-timezone-select") as HTMLSelectElement).disabled).toBe(true);
    const tzSpinner = screen.getByTestId("owner-timezone-save").querySelector("svg");
    expect(tzSpinner?.getAttribute("data-icon")).toBe("inline-start");
    expect(tzSpinner?.getAttribute("class") ?? "").not.toContain("size-3.5");
  });

  it("renders Simplified Chinese copy for clear checkbox and saved-key placeholder", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <ControlledSearchHarness />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("search-settings-card").textContent).toContain(
      "清除已保存的 API 密钥",
    );
    expect(
      screen.getByTestId("search-api-key").getAttribute("placeholder"),
    ).toBe("留空则保留已存密钥");
  });
});
