import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { PolicyDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { SettingsModal } from "../../src/components/settings/settings-modal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function policyDto(overrides: Partial<PolicyDto>): PolicyDto {
  return {
    id: "p-tool",
    name: "Tool write",
    effect: "allow",
    target: "custom_write",
    connector: null,
    action: null,
    host: null,
    method: null,
    path: "docs/a.md",
    description: null,
    enabled: true,
    priority: 10,
    createdAt: "2026-07-01T09:00:00.000Z",
    updatedAt: "2026-07-01T09:00:00.000Z",
    ...overrides,
  };
}

function overviewFixture(options: { populated?: boolean } = {}) {
  const populated = options.populated ?? true;
  const browserItems = [
    ["visit", "Visit websites", "Open pages and read their content inside the Sandbox browser.", "allow"],
    ["form", "Submit forms", "Submit forms, place orders or send messages on a page.", "ask"],
    ["download", "Download files", "Download remote files into the Sandbox workspace.", "allow"],
    ["upload", "Upload files", "Upload workspace files to a website.", "ask"],
    ["credentials", "Fill credentials", "Fill passwords or payment details. Takeover is always recommended.", "ask"],
  ] as const;
  return {
    groups: [
      {
        id: "browser_permissions",
        count: 5,
        items: browserItems.map(([key, name, detail, effect]) => ({
          id: `browser:${key}`,
          name,
          detail,
          effect,
          kind: "browser",
          referenceId: key,
          navigateTab: "browser",
          editable: true,
        })),
      },
      {
        id: "permission_presets",
        count: 2,
        items: [
          {
            id: "preset:connectorDefault",
            name: "Connector presets",
            detail: "Ask before some actions",
            effect: null,
            kind: "preset",
            referenceId: "connectorDefault",
            navigateTab: "permissions",
            presetValue: "partial",
          },
          {
            id: "preset:networkDefault",
            name: "Network access presets",
            detail: "Always ask",
            effect: null,
            kind: "preset",
            referenceId: "networkDefault",
            navigateTab: "permissions",
            presetValue: "always",
          },
        ],
      },
      {
        id: "connectors",
        count: 2,
        items: [
          {
            id: "gmail:read",
            name: "gmail (read)",
            detail: "Default permission",
            effect: "allow",
            kind: "connector",
            referenceId: "gmail:read",
            navigateTab: "connectors",
          },
          {
            id: "mcp:s1",
            name: "MCP · Notes",
            detail: "http · connected · 1 tool",
            effect: null,
            kind: "mcp",
            referenceId: "s1",
            navigateTab: "connectors",
          },
        ],
      },
      {
        id: "tool_policies",
        count: populated ? 1 : 0,
        items: populated
          ? [
              {
                id: "p-tool",
                name: "Tool write",
                detail: "target=custom_write · path=docs/a.md",
                effect: "allow",
                kind: "tool_policy",
                referenceId: "p-tool",
                editable: true,
              },
            ]
          : [],
      },
      {
        id: "websites",
        count: 1,
        items: [
          {
            id: "p-site",
            name: "example.com",
            detail: "Allow site",
            effect: "allow",
            kind: "website_policy",
            referenceId: "p-site",
            editable: true,
          },
        ],
      },
      { id: "spaces", count: 0, items: [] },
      {
        id: "routines",
        count: 1,
        items: [
          {
            id: "r1",
            name: "Morning report",
            detail: "0 9 * * *",
            effect: null,
            kind: "routine",
            referenceId: "r1",
            navigateTab: "notifications",
          },
        ],
      },
      {
        id: "direct_network",
        count: 0,
        items: [],
      },
    ],
  };
}

function stubPermissionsFetch(options: {
  overview?: ReturnType<typeof overviewFixture>;
  policies?: PolicyDto[];
  calls?: Array<{ method: string; url: string }>;
} = {}) {
  let overview = options.overview ?? overviewFixture();
  const policies = options.policies ?? [];
  const calls = options.calls ?? [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({ passthroughDomains: [] });
      }
      if (url === "/api/settings/permissions-overview") {
        return jsonResponse(overview);
      }
      if (url === "/api/settings/permissions/reset" && method === "POST") {
        overview = {
          groups: overview.groups.map((group) => ({
            ...group,
            count: 0,
            items: [],
          })),
        };
        return jsonResponse({
          permissions: {
            visit: "allow",
            form: "ask",
            download: "allow",
            upload: "ask",
            credentials: "ask",
          },
          presets: { connectorDefault: "partial", networkDefault: "partial" },
          policiesRemoved: 1,
        });
      }
      if (url === "/api/settings/browser-permissions") {
        return jsonResponse({
          permissions: {
            visit: "allow",
            form: "ask",
            download: "allow",
            upload: "ask",
            credentials: "ask",
          },
        });
      }
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        return jsonResponse({ entries: [], total: 0 });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

function renderSettings(options: {
  onOpenLibrary?: () => void;
} = {}) {
  return render(
    <LocaleProvider>
      <SettingsModal
        onClose={() => undefined}
        theme="light"
        onSetTheme={() => undefined}
        accent="blue"
        onSetAccent={() => undefined}
        initialTab="permissions"
        onOpenLibrary={options.onOpenLibrary}
        onSignOut={() => undefined}
      />
    </LocaleProvider>,
  );
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Followup v3 Ticket 03 actionable permissions overview in a real browser", () => {
  it("renders real counts and effects, follows deep links, expands direct network and resets defaults", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    stubPermissionsFetch({ overview: overviewFixture({ populated: false }), calls });
    const onOpenLibrary = vi.fn();
    renderSettings({ onOpenLibrary });

    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-websites").textContent).toContain(
        "example.com",
      ),
    );
    expect(
      screen.getByTestId("permissions-group-browser_permissions").textContent,
    ).toContain("访问网站");
    expect(
      screen.getByTestId("permissions-group-browser_permissions").textContent,
    ).toContain("放行");
    expect(
      screen.getByTestId("permissions-group-permission_presets").textContent,
    ).toContain("执行某些操作前询问");
    expect(
      screen.getByTestId("permissions-group-permission_presets").textContent,
    ).toContain("始终询问");
    expect(
      screen.getByTestId("permissions-group-tool_policies").textContent,
    ).toContain("暂无工具策略，使用默认策略");

    fireEvent.click(screen.getByTestId("permissions-empty-action-spaces"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("permissions-empty-action-direct_network"));
    await waitFor(() =>
      expect(screen.getByTestId("advanced-network-panel")).toBeTruthy(),
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("passthrough-domain-input"),
    );

    fireEvent.click(screen.getByTestId("permissions-empty-action-tool_policies"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("policy-name-input"),
    );

    fireEvent.click(
      screen.getByTestId("permissions-group-action-browser_permissions"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("settings-browser-panel")).toBeTruthy(),
    );

    fireEvent.click(screen.getByTestId("settings-nav-permissions"));
    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-websites")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("permissions-reset"));
    const confirm = screen.getByTestId("permissions-reset-confirm");
    const buttons = confirm.querySelectorAll("button");
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/settings/permissions/reset",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId("permissions-notice")).toBeTruthy(),
    );
  });

  it("prefills and scrolls to the Sentinel policy form when editing tool and website policies", async () => {
    const policies = [
      policyDto({ id: "p-tool" }),
      policyDto({
        id: "p-site",
        name: "Allow site",
        effect: "allow",
        target: null,
        path: null,
        host: "example.com",
      }),
    ];
    stubPermissionsFetch({ overview: overviewFixture(), policies });
    renderSettings();

    await waitFor(() =>
      expect(screen.getAllByTestId("policy-card")).toHaveLength(2),
    );
    const form = screen.getByTestId("sentinel-policy-form") as HTMLFormElement;
    const scrollSpy = vi.fn();
    form.scrollIntoView = scrollSpy;

    fireEvent.click(screen.getByTestId("permissions-edit-p-tool"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe("Tool write"),
    );
    expect(
      (screen.getByTestId("policy-target-input") as HTMLInputElement).value,
    ).toBe("custom_write");
    expect(
      (screen.getByTestId("policy-path-input") as HTMLInputElement).value,
    ).toBe("docs/a.md");
    expect(scrollSpy).toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByTestId("policy-name-input"),
    );

    fireEvent.click(screen.getByTestId("permissions-edit-p-site"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe("Allow site"),
    );
    expect(
      (screen.getByTestId("policy-host-input") as HTMLInputElement).value,
    ).toBe("example.com");
    expect(scrollSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps grouped cards and row actions inside a 390px viewport without overflow", async () => {
    await page.viewport(390, 844);
    stubPermissionsFetch({ overview: overviewFixture() });
    renderSettings();
    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-websites")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(screen.getByTestId("permissions-edit-p-tool")).toBeTruthy(),
    );
    const overview = screen.getByTestId("permissions-overview");
    const rect = overview.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(390);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );
    expect(overview.scrollWidth).toBeLessThanOrEqual(overview.clientWidth + 1);
    const edit = screen.getByTestId("permissions-edit-p-tool").getBoundingClientRect();
    expect(edit.right).toBeLessThanOrEqual(390);
  });
});
