import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataResetResponse, GoogleWorkspaceConnectorDto } from "@muse/shared";
import {
  GoogleConnectorCard,
  GoogleOAuthGuide,
} from "../src/components/connectors/google-oauth-card";
import {
  DataControlsPanel,
  DataMemoryCard,
  DataResetCard,
} from "../src/components/settings/data-controls-panel";
import { LocaleProvider } from "../src/lib/i18n";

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

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function makeConnector(
  overrides: Partial<GoogleWorkspaceConnectorDto> = {},
): GoogleWorkspaceConnectorDto {
  return {
    id: "google-workspace",
    name: "Google Workspace",
    configured: true,
    connected: true,
    needsReauth: false,
    status: "connected",
    clientIdMasked: "123456…apps.googleusercontent.com",
    redirectUri: "http://127.0.0.1:4310/api/connectors/google/callback",
    accountEmail: "owner@example.com",
    scopes: ["gmail.modify", "calendar"],
    connectedAt: "2026-12-29T00:00:00.000Z",
    accessTokenExpiresAt: "2026-12-29T01:00:00.000Z",
    lastRefreshAt: "2026-12-29T00:30:00.000Z",
    lastError: null,
    ...overrides,
  };
}

function assertCleanInlineStartIcon(
  button: HTMLElement,
  { spinning }: { spinning: boolean },
) {
  const icon = button.querySelector("svg[data-icon='inline-start']");
  expect(
    icon,
    `${button.getAttribute("data-testid") ?? button.textContent} should render svg[data-icon="inline-start"]`,
  ).toBeTruthy();
  const className = icon?.getAttribute("class") ?? "";
  expect(className).not.toContain("size-3.5");
  expect(className).not.toContain("size-4");
  if (spinning) {
    expect(className).toContain("animate-spin");
  } else {
    expect(className).not.toContain("animate-spin");
  }
}

describe("Ticket 04 v20 GoogleConnectorCard & GoogleOAuthGuide decomposition", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders disconnected, needs_reauth, and connected states with expected controls", () => {
    const onDisconnect = vi.fn();
    const { container, rerender } = render(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={makeConnector({
            configured: false,
            connected: false,
            needsReauth: false,
            status: "disconnected",
            clientIdMasked: null,
            accountEmail: null,
            accessTokenExpiresAt: null,
            lastRefreshAt: null,
          })}
          busy={null}
          onDisconnect={onDisconnect}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("google-connector-card").getAttribute("data-status")).toBe(
      "disconnected",
    );
    expect(screen.getByTestId("google-connector-status").textContent).toContain(
      "Not connected",
    );
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeDisabled();
    expect(screen.queryByTestId("google-disconnect")).toBeNull();
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    rerender(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={makeConnector({
            connected: false,
            needsReauth: true,
            status: "needs_reauth",
            lastError: "Token expired",
          })}
          busy={null}
          onDisconnect={onDisconnect}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("google-needs-reauth")).toBeTruthy();
    expect(screen.getByTestId("google-connect").textContent).toContain(
      "Reauthorize Google",
    );
    assertCleanInlineStartIcon(screen.getByTestId("google-connect"), {
      spinning: false,
    });

    rerender(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={makeConnector()}
          busy={null}
          onDisconnect={onDisconnect}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("google-account-email").textContent).toBe(
      "owner@example.com",
    );
    expect(screen.getByTestId("google-connect").textContent).toContain(
      "Reconnect Google",
    );
    const disconnectBtn = screen.getByTestId("google-disconnect");
    assertCleanInlineStartIcon(disconnectBtn, { spinning: false });
    fireEvent.click(disconnectBtn);
    expect(onDisconnect).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <GoogleConnectorCard
          connector={makeConnector()}
          busy="disconnect"
          onDisconnect={onDisconnect}
        />
      </LocaleProvider>,
    );
    const busyDisconnectBtn = screen.getByTestId("google-disconnect") as HTMLButtonElement;
    expect(busyDisconnectBtn.getAttribute("aria-busy")).toBe("true");
    expect(busyDisconnectBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(busyDisconnectBtn, { spinning: true });
  });

  it("renders GoogleOAuthGuide instructions, controlled inputs, submit handler, and busy spinners", () => {
    const onClientIdChange = vi.fn();
    const onClientSecretChange = vi.fn();
    const onRedirectUriChange = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    const connector = makeConnector();
    const baseProps = {
      connector,
      redirectUri: connector.redirectUri,
      clientId: "cid-1",
      clientSecret: "csec-1",
      onClientIdChange,
      onClientSecretChange,
      onRedirectUriChange,
      onSubmit,
    };

    const { container, rerender } = render(
      <LocaleProvider>
        <GoogleOAuthGuide {...baseProps} busy={null} />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("google-oauth-guide")).toBeTruthy();
    expect(screen.getByTestId("google-redirect-uri-display").textContent).toBe(
      connector.redirectUri,
    );
    expect(screen.getByTestId("google-testing-mode-warning")).toBeTruthy();
    expect(screen.getByTestId("google-oauth-guide").querySelectorAll("ol > li").length).toBe(4);
    expect(container.textContent ?? "").not.toMatch(CJK_RE);

    fireEvent.change(screen.getByTestId("google-client-id-input"), {
      target: { value: "cid-2" },
    });
    fireEvent.change(screen.getByTestId("google-client-secret-input"), {
      target: { value: "csec-2" },
    });
    fireEvent.change(screen.getByTestId("google-redirect-uri-input"), {
      target: { value: "https://muse.example/callback" },
    });
    expect(onClientIdChange).toHaveBeenCalledWith("cid-2");
    expect(onClientSecretChange).toHaveBeenCalledWith("csec-2");
    expect(onRedirectUriChange).toHaveBeenCalledWith("https://muse.example/callback");

    const saveBtn = screen.getByTestId("google-save-credentials") as HTMLButtonElement;
    expect(saveBtn.getAttribute("aria-busy")).toBe("false");
    assertCleanInlineStartIcon(saveBtn, { spinning: false });
    fireEvent.click(saveBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <GoogleOAuthGuide {...baseProps} busy="disconnect" />
      </LocaleProvider>,
    );
    const disconnectBusySave = screen.getByTestId(
      "google-save-credentials",
    ) as HTMLButtonElement;
    expect(disconnectBusySave.disabled).toBe(true);
    expect(disconnectBusySave.getAttribute("aria-busy")).toBe("false");
    assertCleanInlineStartIcon(disconnectBusySave, { spinning: false });

    rerender(
      <LocaleProvider>
        <GoogleOAuthGuide {...baseProps} busy="credentials" />
      </LocaleProvider>,
    );
    const credBusySave = screen.getByTestId(
      "google-save-credentials",
    ) as HTMLButtonElement;
    expect(credBusySave.disabled).toBe(true);
    expect(credBusySave.getAttribute("aria-busy")).toBe("true");
    assertCleanInlineStartIcon(credBusySave, { spinning: true });
    expect(screen.getByTestId("google-client-id-input")).toBeDisabled();
    expect(screen.getByTestId("google-client-secret-input")).toBeDisabled();
    expect(screen.getByTestId("google-redirect-uri-input")).toBeDisabled();
  });
});

describe("Ticket 04 v20 DataMemoryCard, DataResetCard & DataControlsPanel decomposition", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders DataMemoryCard export/import states, busy spinners, and callbacks via props", () => {
    const onOpenMemoryManager = vi.fn();
    const onExportMemory = vi.fn();
    const onToggleImportOpen = vi.fn();
    const onImportTextChange = vi.fn();
    const onSubmitImport = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    const onImportFile = vi.fn();
    const onCancelImport = vi.fn();
    const baseProps = {
      busy: null as "memory-export" | "memory-import" | null,
      importOpen: false,
      importText: "",
      onOpenMemoryManager,
      onExportMemory,
      onToggleImportOpen,
      onImportTextChange,
      onSubmitImport,
      onImportFile,
      onCancelImport,
    };

    const { rerender } = render(
      <LocaleProvider>
        <DataMemoryCard {...baseProps} />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("memory-manage-open"));
    expect(onOpenMemoryManager).toHaveBeenCalledTimes(1);

    const exportBtn = screen.getByTestId("data-memory-export") as HTMLButtonElement;
    assertCleanInlineStartIcon(exportBtn, { spinning: false });
    fireEvent.click(exportBtn);
    expect(onExportMemory).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("data-memory-import-open"));
    expect(onToggleImportOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("data-memory-import-form")).toBeNull();

    rerender(
      <LocaleProvider>
        <DataMemoryCard {...baseProps} busy="memory-export" />
      </LocaleProvider>,
    );
    const busyExportBtn = screen.getByTestId("data-memory-export") as HTMLButtonElement;
    expect(busyExportBtn.getAttribute("aria-busy")).toBe("true");
    expect(busyExportBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(busyExportBtn, { spinning: true });

    rerender(
      <LocaleProvider>
        <DataMemoryCard {...baseProps} importOpen={true} importText="   " />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("data-memory-import-submit")).toBeDisabled();
    fireEvent.change(screen.getByTestId("data-memory-import-text"), {
      target: { value: "# Fact\n- Likes tea" },
    });
    expect(onImportTextChange).toHaveBeenCalledWith("# Fact\n- Likes tea");

    rerender(
      <LocaleProvider>
        <DataMemoryCard {...baseProps} importOpen={true} importText="# Fact" />
      </LocaleProvider>,
    );
    const submitBtn = screen.getByTestId("data-memory-import-submit") as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    assertCleanInlineStartIcon(submitBtn, { spinning: false });
    fireEvent.click(submitBtn);
    expect(onSubmitImport).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancelImport).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <DataMemoryCard
          {...baseProps}
          busy="memory-import"
          importOpen={true}
          importText="# Fact"
        />
      </LocaleProvider>,
    );
    const busySubmitBtn = screen.getByTestId("data-memory-import-submit") as HTMLButtonElement;
    expect(busySubmitBtn.getAttribute("aria-busy")).toBe("true");
    expect(busySubmitBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(busySubmitBtn, { spinning: true });
  });

  it("renders DataResetCard confirmation gating, busy spinner, and sandbox reset slot", () => {
    const onResetConfirmationChange = vi.fn();
    const onResetMuse = vi.fn();
    const onToggleSandboxReset = vi.fn();
    const baseProps = {
      busy: null as "reset" | null,
      resetConfirmation: "",
      resetConfirmed: false,
      sandboxResetOpen: false,
      onResetConfirmationChange,
      onResetMuse,
      onToggleSandboxReset,
    };

    const { rerender } = render(
      <LocaleProvider>
        <DataResetCard {...baseProps} />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("data-reset-submit")).toBeDisabled();
    expect(
      screen.getByTestId("sandbox-reset-toggle").getAttribute("aria-expanded"),
    ).toBe("false");
    fireEvent.change(screen.getByTestId("data-reset-confirmation"), {
      target: { value: "RESET" },
    });
    expect(onResetConfirmationChange).toHaveBeenCalledWith("RESET");
    fireEvent.click(screen.getByTestId("sandbox-reset-toggle"));
    expect(onToggleSandboxReset).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <DataResetCard
          {...baseProps}
          resetConfirmation="RESET"
          resetConfirmed={true}
          sandboxResetOpen={true}
          sandboxResetContent={<div data-testid="slot-sandbox-reset">Slot</div>}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("sandbox-reset-toggle").getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByTestId("slot-sandbox-reset").textContent).toBe("Slot");
    const resetBtn = screen.getByTestId("data-reset-submit") as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(false);
    assertCleanInlineStartIcon(resetBtn, { spinning: false });
    fireEvent.click(resetBtn);
    expect(onResetMuse).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <DataResetCard
          {...baseProps}
          busy="reset"
          resetConfirmation="RESET"
          resetConfirmed={true}
        />
      </LocaleProvider>,
    );
    const busyResetBtn = screen.getByTestId("data-reset-submit") as HTMLButtonElement;
    expect(busyResetBtn.getAttribute("aria-busy")).toBe("true");
    expect(busyResetBtn.disabled).toBe(true);
    assertCleanInlineStartIcon(busyResetBtn, { spinning: true });
  });

  it("coordinates memory manager dialog, reset confirmation gating, busy state, and sandbox reset panel", async () => {
    const resetReq = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/data/reset" && init?.method === "POST") {
          return resetReq.promise;
        }
        if (url.startsWith("/api/memories")) {
          return Promise.resolve(jsonResponse({ memories: [] }));
        }
        if (url === "/api/settings/memory") {
          return Promise.resolve(
            jsonResponse({
              autoExtract: true,
              embedding: {
                provider: null,
                model: null,
                configured: false,
              },
            }),
          );
        }
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: [] }));
        }
        return Promise.resolve(jsonResponse({ ok: true }));
      }),
    );

    render(
      <LocaleProvider>
        <DataControlsPanel />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("data-memory-open"));
    fireEvent.click(screen.getByTestId("memory-manage-open"));
    expect(screen.getByTestId("memory-manager-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("memory-manager-close"));
    expect(screen.queryByTestId("memory-manager-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("data-subpage-back"));

    fireEvent.click(screen.getByTestId("data-reset-open"));
    const confirmInput = screen.getByTestId("data-reset-confirmation");
    const submitReset = screen.getByTestId("data-reset-submit") as HTMLButtonElement;
    fireEvent.change(confirmInput, { target: { value: "reset" } });
    expect(submitReset.disabled).toBe(true);

    fireEvent.change(confirmInput, { target: { value: "RESET" } });
    expect(submitReset.disabled).toBe(false);
    fireEvent.click(submitReset);
    expect(submitReset.getAttribute("aria-busy")).toBe("true");
    assertCleanInlineStartIcon(submitReset, { spinning: true });

    const payload: DataResetResponse = {
      reset: true,
      resetAt: "2026-12-29T00:00:00.000Z",
      sandboxReset: true,
      preserved: { owner: true, masterKey: true },
    };
    resetReq.resolve(jsonResponse(payload));
    await waitFor(() => {
      expect(screen.getByTestId("data-controls-notice")).toBeTruthy();
    });
    expect(screen.getByTestId("data-reset-submit").getAttribute("aria-busy")).toBe("false");

    fireEvent.change(confirmInput, { target: { value: "重置" } });
    expect((screen.getByTestId("data-reset-submit") as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByTestId("sandbox-reset-toggle"));
    expect(
      screen.getByTestId("sandbox-reset-toggle").getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByTestId("sandbox-reset-panel")).toBeTruthy();
  });
});
