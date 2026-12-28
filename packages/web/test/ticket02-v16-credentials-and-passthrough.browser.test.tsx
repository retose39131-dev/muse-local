import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PassthroughDomainDto,
  PasskeyDto,
  WebsiteCredentialDto,
} from "@muse/shared";
import { PermissionsSettingsPanel } from "../src/components/settings/permissions-settings-panel";
import {
  DirectNetworkDetail,
} from "../src/components/settings/permissions/permissions-direct-network-detail";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "../src/components/settings/permissions/permissions-detail-types";
import {
  SecureCredentialStorage,
  type SecureCredentialStorageProps,
} from "../src/components/settings/secure-credential-storage";
import { PasskeySettingsPanel } from "../src/components/views/passkey-settings-panel";
import { LocaleProvider } from "../src/lib/i18n";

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
  name: "Example Login",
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

const PASSKEY: PasskeyDto = {
  id: "pk-1",
  name: "MacBook Touch ID",
  deviceType: "multiDevice",
  backedUp: true,
  transports: ["internal"],
  createdAt: "2026-12-29T00:00:00.000Z",
  lastUsedAt: null,
};

function makeCredentialProps(
  overrides: Partial<SecureCredentialStorageProps> = {},
): SecureCredentialStorageProps {
  return {
    credentials: [CREDENTIAL],
    loading: false,
    form: { url: "", name: "", username: "", password: "" },
    editingId: null,
    showFormPassword: false,
    busy: false,
    revealingId: null,
    revealed: {},
    notice: null,
    onFieldChange: vi.fn(),
    onToggleShowFormPassword: vi.fn(),
    onSubmit: vi.fn((event) => event.preventDefault()),
    onCancelEdit: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onToggleReveal: vi.fn(),
    ...overrides,
  };
}

function makeDetailData(
  overrides: Partial<PermissionsDetailData> = {},
): PermissionsDetailData {
  return {
    connectorItems: [],
    toolPolicyItems: [],
    websiteItems: [],
    spaceItems: [],
    routineItems: [],
    domains: [DOMAIN],
    domainDraft: "",
    busy: false,
    notice: null,
    domainInputRef: createRef<HTMLInputElement>(),
    ...overrides,
  };
}

function makeDetailCallbacks(
  overrides: Partial<PermissionsDetailCallbacks> = {},
): PermissionsDetailCallbacks {
  return {
    onBack: vi.fn(),
    onOpenTab: vi.fn(),
    onOpenLibrary: vi.fn(),
    onOpenPolicyEditor: vi.fn(),
    onDomainDraftChange: vi.fn(),
    onAddDomain: vi.fn(),
    onDeleteDomain: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v16 browser behavior", () => {
  it("renders data-editing, aria-busy, inline-start Spinner, and optional copy action in SecureCredentialStorage", () => {
    const onCopyPassword = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SecureCredentialStorage {...makeCredentialProps()} />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("website-credential-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    expect(form.getAttribute("aria-busy")).toBe("false");
    expect(screen.queryByTestId("website-credential-copy")).toBeNull();
    expect(screen.getByTestId("secure-credential-storage")).toBeTruthy();
    expect(screen.getByTestId("website-credential-submit")).toBeTruthy();
    expect(screen.getByTestId("website-credential-reveal")).toBeTruthy();
    expect(screen.getByTestId("website-credential-edit")).toBeTruthy();
    expect(screen.getByTestId("website-credential-delete")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          {...makeCredentialProps({
            editingId: CREDENTIAL.id,
            busy: true,
            onCopyPassword,
          })}
        />
      </LocaleProvider>,
    );

    expect(form.getAttribute("data-editing")).toBe("true");
    expect(form.getAttribute("aria-busy")).toBe("true");
    const submit = screen.getByTestId("website-credential-submit");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.querySelector('svg[data-icon="inline-start"]')).toBeTruthy();

    const copyBtn = screen.getByTestId("website-credential-copy");
    fireEvent.click(copyBtn);
    expect(onCopyPassword).toHaveBeenCalledWith(CREDENTIAL);
  });

  it("supports optional description input and live Switch toggle on DirectNetworkDetail and PermissionsSettingsPanel", async () => {
    const onDescriptionChange = vi.fn();
    const onToggleDomain = vi.fn();
    const view = render(
      <LocaleProvider>
        <DirectNetworkDetail
          data={makeDetailData({
            domains: [DOMAIN, { ...DOMAIN, id: "pt-2", domain: "paused.example.com", enabled: false }],
            domainDescriptionDraft: "Local note",
          })}
          callbacks={makeDetailCallbacks({
            onDomainDescriptionDraftChange: onDescriptionChange,
            onToggleDomain,
          })}
        />
      </LocaleProvider>,
    );

    const descInput = screen.getByTestId(
      "passthrough-domain-description",
    ) as HTMLInputElement;
    expect(descInput.value).toBe("Local note");
    fireEvent.change(descInput, { target: { value: "Updated note" } });
    expect(onDescriptionChange).toHaveBeenCalledWith("Updated note");

    const rows = screen.getAllByTestId("passthrough-domain-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.getAttribute("data-domain-id")).toBe("pt-1");
    expect(rows[0]!.getAttribute("data-enabled")).toBe("true");
    expect(rows[1]!.getAttribute("data-domain-id")).toBe("pt-2");
    expect(rows[1]!.getAttribute("data-enabled")).toBe("false");
    expect(rows[1]!.textContent).toContain("Paused");

    const toggles = screen.getAllByTestId("passthrough-domain-toggle");
    expect(toggles[0]!.getAttribute("role")).toBe("switch");
    expect(toggles[0]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggles[0]!);
    expect(onToggleDomain).toHaveBeenCalledWith(DOMAIN, false);
    view.unmount();

    // End-to-end panel toggle persistence via fetch stub
    let domains = [DOMAIN];
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url, body });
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
        if (url === "/api/sentinel/passthrough" && method === "POST") {
          const payload = body as { domain: string; description?: string };
          const created: PassthroughDomainDto = {
            id: "pt-new",
            domain: payload.domain,
            description: payload.description ?? null,
            enabled: true,
            createdAt: "2026-12-29T00:00:00.000Z",
            updatedAt: "2026-12-29T00:00:00.000Z",
          };
          domains = [...domains, created];
          return Promise.resolve(jsonResponse({ passthroughDomain: created }, 201));
        }
        if (url === "/api/sentinel/passthrough/pt-1" && method === "PUT") {
          const payload = body as { enabled: boolean };
          domains = domains.map((item) =>
            item.id === "pt-1" ? { ...item, enabled: payload.enabled } : item,
          );
          return Promise.resolve(
            jsonResponse({ passthroughDomain: domains.find((i) => i.id === "pt-1") }),
          );
        }
        if (url === "/api/settings/permissions-overview" && method === "GET") {
          return Promise.resolve(
            jsonResponse({
              groups: [
                {
                  id: "direct_network",
                  count: domains.length,
                  items: [],
                },
              ],
            }),
          );
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    render(
      <LocaleProvider>
        <PermissionsSettingsPanel />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-direct_network")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("permissions-group-direct_network"));

    fireEvent.change(screen.getByTestId("passthrough-domain-input"), {
      target: { value: "edge.example.com" },
    });
    fireEvent.change(screen.getByTestId("passthrough-domain-description"), {
      target: { value: "Edge bypass" },
    });
    fireEvent.click(screen.getByTestId("passthrough-domain-add"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/sentinel/passthrough" &&
            (call.body as { description?: string }).description === "Edge bypass",
        ),
      ).toBe(true),
    );
    await waitFor(() => {
      const btn = screen.getByTestId("passthrough-domain-add") as HTMLButtonElement;
      const firstToggle = screen
        .getAllByTestId("passthrough-domain-row")
        .find((row) => row.getAttribute("data-domain-id") === "pt-1")
        ?.querySelector('[data-testid="passthrough-domain-toggle"]') as HTMLButtonElement | null;
      expect(btn).toBeTruthy();
      expect(firstToggle?.disabled).toBe(false);
    });

    const firstRow = screen
      .getAllByTestId("passthrough-domain-row")
      .find((row) => row.getAttribute("data-domain-id") === "pt-1")!;
    const firstToggle = firstRow.querySelector(
      '[data-testid="passthrough-domain-toggle"]',
    )!;
    fireEvent.click(firstToggle);
    await waitFor(() =>
      expect(firstRow.getAttribute("data-enabled")).toBe("false"),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/sentinel/passthrough/pt-1" &&
          (call.body as { enabled?: boolean }).enabled === false,
      ),
    ).toBe(true);

    await waitFor(() =>
      expect((firstToggle as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(firstToggle);
    await waitFor(() =>
      expect(firstRow.getAttribute("data-enabled")).toBe("true"),
    );
  });

  it("renders PasskeySettingsPanel with glass Card, Badge count, aria-busy, and data-icon without manual icon sizing on buttons", async () => {
    const registerGate = deferred<Response>();
    const deleteGate = deferred<Response>();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/auth/passkeys" && method === "GET") {
          return Promise.resolve(jsonResponse({ passkeys: [PASSKEY] }));
        }
        if (url === "/api/auth/passkeys/register/options" && method === "POST") {
          return registerGate.promise;
        }
        if (url === "/api/auth/passkeys/pk-1" && method === "DELETE") {
          return deleteGate.promise;
        }
        return Promise.resolve(jsonResponse({ error: { message: "nf" } }, 404));
      }),
    );

    render(
      <LocaleProvider>
        <PasskeySettingsPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("passkey-card")).toBeTruthy(),
    );

    const panel = screen.getByTestId("passkey-settings-panel");
    const countBadge = screen.getByTestId("passkey-count");
    const glassCard = countBadge.closest(".backdrop-blur");
    expect(glassCard).toBeTruthy();
    expect(glassCard?.className).toContain("rounded-2xl");
    expect(panel.contains(glassCard)).toBe(true);
    expect(countBadge.className).toContain("rounded-full");

    const registerBtn = screen.getByTestId("passkey-register-submit");
    const registerIcon = registerBtn.querySelector(
      'svg[data-icon="inline-start"]',
    );
    expect(registerIcon).toBeTruthy();
    expect(registerIcon?.getAttribute("class") ?? "").not.toContain("size-3.5");
    expect(registerBtn.getAttribute("aria-busy")).toBe("false");

    const deleteBtn = screen.getByTestId("passkey-delete");
    const deleteIcon = deleteBtn.querySelector("svg");
    expect(deleteIcon).toBeTruthy();
    expect(deleteIcon?.getAttribute("class") ?? "").not.toContain("size-3.5");

    // Trigger registering pending state (only if WebAuthn supported in browser)
    if (!registerBtn.hasAttribute("disabled")) {
      fireEvent.click(registerBtn);
      await waitFor(() =>
        expect(registerBtn.getAttribute("aria-busy")).toBe("true"),
      );
      expect(
        registerBtn.querySelector('svg[data-icon="inline-start"]'),
      ).toBeTruthy();
      registerGate.resolve(
        jsonResponse({ error: { message: "cancelled" } }, 400),
      );
      await waitFor(() =>
        expect(registerBtn.getAttribute("aria-busy")).toBe("false"),
      );
    }

    fireEvent.click(deleteBtn);
    await waitFor(() =>
      expect(deleteBtn.getAttribute("aria-busy")).toBe("true"),
    );
    expect(
      deleteBtn.querySelector('svg[data-icon="inline-start"]'),
    ).toBeTruthy();
    deleteGate.resolve(new Response(null, { status: 204 }));
    await waitFor(() =>
      expect(screen.getByTestId("passkey-empty")).toBeTruthy(),
    );
  });
});
