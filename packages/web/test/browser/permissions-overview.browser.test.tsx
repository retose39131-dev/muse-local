import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { PassthroughDomainDto, PolicyDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { SettingsModal, type SettingsTab } from "../../src/components/settings/settings-modal";
import { PermissionsSettingsPanel } from "../../src/components/settings/permissions-settings-panel";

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
        count: populated ? 2 : 0,
        items: populated
          ? [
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
            ]
          : [],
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
        count: populated ? 1 : 0,
        items: populated
          ? [
              {
                id: "p-site",
                name: "example.com",
                detail: "Allow site",
                effect: "allow",
                kind: "website_policy",
                referenceId: "p-site",
                editable: true,
              },
            ]
          : [],
      },
      {
        id: "spaces",
        count: populated ? 1 : 0,
        items: populated
          ? [
              {
                id: "space-1",
                name: "Quarterly report",
                detail: "report.html",
                effect: null,
                kind: "space",
                referenceId: "space-1",
                navigateTab: "library",
              },
            ]
          : [],
      },
      {
        id: "routines",
        count: populated ? 1 : 0,
        items: populated
          ? [
              {
                id: "r1",
                name: "Morning report",
                detail: "0 9 * * *",
                effect: null,
                kind: "routine",
                referenceId: "r1",
                navigateTab: "notifications",
              },
            ]
          : [],
      },
      {
        id: "direct_network",
        count: populated ? 1 : 0,
        items: populated
          ? [
              {
                id: "d1",
                name: "direct.example.com",
                detail: "Local gateway",
                effect: "allow",
                kind: "direct_network",
                referenceId: "d1",
              },
            ]
          : [],
      },
    ],
  };
}

function stubPermissionsFetch(
  options: {
    overview?: ReturnType<typeof overviewFixture>;
    policies?: PolicyDto[];
    domains?: PassthroughDomainDto[];
    calls?: Array<{ method: string; url: string; body?: unknown }>;
  } = {},
) {
  const overview = options.overview ?? overviewFixture();
  const policies = options.policies ?? [];
  let domains = options.domains ?? [
    {
      id: "d1",
      domain: "direct.example.com",
      description: "Local gateway",
      enabled: true,
      createdAt: "2026-07-01T09:00:00.000Z",
      updatedAt: "2026-07-01T09:00:00.000Z",
    },
  ];
  let presets = { connectorDefault: "partial", networkDefault: "partial" };
  const calls = options.calls ?? [];
  let domainSequence = 2;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });
      if (url === "/api/settings/permission-presets" && method === "GET") {
        return jsonResponse({ presets });
      }
      if (url === "/api/settings/permission-presets" && method === "PUT") {
        presets = { ...presets, ...(body as Partial<typeof presets>) };
        return jsonResponse({ presets });
      }
      if (url === "/api/sentinel/passthrough" && method === "GET") {
        return jsonResponse({ passthroughDomains: domains });
      }
      if (url === "/api/sentinel/passthrough" && method === "POST") {
        const domain: PassthroughDomainDto = {
          id: `d${domainSequence++}`,
          domain: String((body as { domain?: string })?.domain ?? ""),
          description: null,
          enabled: true,
          createdAt: "2026-07-01T09:00:00.000Z",
          updatedAt: "2026-07-01T09:00:00.000Z",
        };
        domains = [...domains, domain];
        return jsonResponse({ passthroughDomain: domain }, 201);
      }
      if (url.startsWith("/api/sentinel/passthrough/") && method === "DELETE") {
        const id = decodeURIComponent(url.slice("/api/sentinel/passthrough/".length));
        domains = domains.filter((item) => item.id !== id);
        return jsonResponse(null, 204);
      }
      if (url === "/api/settings/permissions-overview") {
        return jsonResponse(overview);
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

function renderSettings(options: { onOpenLibrary?: () => void } = {}) {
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

function renderPanel(options: {
  onOpenTab?: (tab: SettingsTab) => void;
  onOpenLibrary?: () => void;
} = {}) {
  return render(
    <LocaleProvider>
      <PermissionsSettingsPanel
        onOpenTab={options.onOpenTab}
        onOpenLibrary={options.onOpenLibrary}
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

describe("Followup v4 Ticket 02 Muse permissions page in a real browser", () => {
  it("renders the Muse layout with two preset cards and five management rows only", async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    stubPermissionsFetch({ calls });
    renderSettings();

    await waitFor(() =>
      expect(screen.getByTestId("permissions-overview")).toBeTruthy(),
    );
    const panel = screen.getByTestId("settings-permissions-panel");
    expect(within(panel).queryByText("权限")).toBeNull();
    expect(screen.queryByTestId("permissions-reset")).toBeNull();
    expect(screen.queryByTestId("permissions-reset-confirm")).toBeNull();
    expect(screen.queryByTestId("advanced-network-toggle")).toBeNull();
    expect(screen.queryByTestId("advanced-network-panel")).toBeNull();
    expect(screen.queryByTestId("sentinel-view")).toBeNull();

    expect(panel.textContent).toContain("连接器默认设置");
    expect(panel.textContent).toContain("网页访问默认设置");
    expect(panel.textContent).toContain("管理权限");
    expect(panel.textContent).toContain("在执行可能分享你的信息或做出重要更改的操作之前");
    expect(panel.textContent).toContain("在执行任何操作之前");
    expect(panel.textContent).toContain("当你的信息可能被分享，或访问陌生网站时");
    expect(panel.textContent).toContain("访问任何网站前先询问");

    const partial = screen.getByTestId("connector-default-partial");
    const always = screen.getByTestId("connector-default-always");
    expect(partial.getAttribute("aria-checked")).toBe("true");
    expect(partial.querySelector("svg")).toBeTruthy();
    expect(always.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(always);
    await waitFor(() =>
      expect(screen.getByTestId("connector-default-always").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/settings/permission-presets" &&
          (call.body as { connectorDefault?: string }).connectorDefault === "always",
      ),
    ).toBe(true);

    fireEvent.click(screen.getByTestId("network-default-partial"));
    await waitFor(() =>
      expect(screen.getByTestId("network-default-partial").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );

    const rows = within(panel).getAllByTestId(
      /^permissions-group-(connectors|websites|spaces|routines|direct_network)$/,
    );
    expect(rows).toHaveLength(5);
    expect(screen.queryByTestId("permissions-group-browser_permissions")).toBeNull();
    expect(screen.queryByTestId("permissions-group-permission_presets")).toBeNull();
    expect(screen.queryByTestId("permissions-group-tool_policies")).toBeNull();
    expect(screen.getByTestId("permissions-group-connectors").textContent).toContain("连接器");
    expect(screen.getByTestId("permissions-group-websites").textContent).toContain("网站");
    expect(screen.getByTestId("permissions-group-spaces").textContent).toContain("空间");
    expect(screen.getByTestId("permissions-group-routines").textContent).toContain("定时任务");
    expect(screen.getByTestId("permissions-group-direct_network").textContent).toContain(
      "直接网络协议",
    );
    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("3"),
    );
    expect(screen.getByTestId("permissions-count-websites").textContent).toBe("1");
    expect(screen.getByTestId("permissions-count-spaces").textContent).toBe("1");
    expect(screen.getByTestId("permissions-count-routines").textContent).toBe("1");
    expect(screen.getByTestId("permissions-count-direct_network").textContent).toBe("1");
  });

  it("opens each detail subpage with back navigation, deep links and inline direct-network CRUD", async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    stubPermissionsFetch({ calls });
    const onOpenTab = vi.fn();
    const onOpenLibrary = vi.fn();
    renderPanel({ onOpenTab, onOpenLibrary });

    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-connectors")).toBeTruthy(),
    );

    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    expect(screen.getByTestId("permissions-detail")).toBeTruthy();
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe("连接器");
    expect(screen.getByTestId("permissions-detail-connectors").textContent).toContain(
      "gmail (read)",
    );
    expect(screen.getByTestId("permissions-detail-connectors").textContent).toContain(
      "MCP · Notes",
    );
    expect(screen.getByTestId("permissions-detail-tool-policies").textContent).toContain(
      "Tool write",
    );
    fireEvent.click(screen.getByTestId("permissions-open-gmail:read"));
    expect(onOpenTab).toHaveBeenCalledWith("connectors");
    fireEvent.click(screen.getByTestId("permissions-detail-back"));
    expect(screen.queryByTestId("permissions-detail")).toBeNull();

    fireEvent.click(screen.getByTestId("permissions-group-websites"));
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe("网站");
    expect(screen.getByTestId("permissions-detail-websites").textContent).toContain(
      "example.com",
    );
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-spaces"));
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe("空间");
    expect(screen.getByTestId("permissions-detail-spaces").textContent).toContain(
      "Quarterly report",
    );
    fireEvent.click(screen.getByTestId("permissions-open-space-1"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-routines"));
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe("定时任务");
    expect(screen.getByTestId("permissions-detail-routines").textContent).toContain(
      "Morning report",
    );
    fireEvent.click(screen.getByTestId("permissions-open-r1"));
    expect(onOpenTab).toHaveBeenCalledWith("notifications");
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-direct_network"));
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe(
      "直接网络协议",
    );
    const directPanel = screen.getByTestId("permissions-detail-direct-network");
    expect(directPanel.textContent).toContain("direct.example.com");
    const input = screen.getByTestId("passthrough-domain-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "new.example.com" } });
    fireEvent.click(screen.getByTestId("passthrough-domain-add"));
    await waitFor(() =>
      expect(screen.getByTestId("permissions-detail-direct-network").textContent).toContain(
        "new.example.com",
      ),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "POST" &&
          call.url === "/api/sentinel/passthrough" &&
          (call.body as { domain?: string }).domain === "new.example.com",
      ),
    ).toBe(true);
    const rowsBeforeDelete = screen.getAllByTestId("passthrough-domain-row");
    const newRow = rowsBeforeDelete.find((row) =>
      row.textContent?.includes("new.example.com"),
    );
    expect(newRow).toBeTruthy();
    const deleteButton = within(newRow!).getByTestId(
      "passthrough-domain-delete",
    ) as HTMLButtonElement;
    await waitFor(() => expect(deleteButton.disabled).toBe(false));
    fireEvent.click(deleteButton);
    await waitFor(() =>
      expect(screen.getByTestId("permissions-detail-direct-network").textContent).not.toContain(
        "new.example.com",
      ),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "DELETE" &&
          call.url.startsWith("/api/sentinel/passthrough/"),
      ),
    ).toBe(true);
  });

  it("prefills and clears the policy editor for tool and website policies", async () => {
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
    const calls = stubPermissionsFetch({ overview: overviewFixture(), policies });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-connectors")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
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
    expect(document.activeElement).toBe(
      screen.getByTestId("policy-name-input"),
    );
    const overviewCallsBeforeBack = calls.filter(
      (call) => call.url === "/api/settings/permissions-overview",
    ).length;
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    expect(screen.getByTestId("permissions-detail-connectors")).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.filter((call) => call.url === "/api/settings/permissions-overview")
          .length,
      ).toBeGreaterThan(overviewCallsBeforeBack),
    );

    fireEvent.click(screen.getByTestId("permissions-new-tool-policy"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    expect(
      (screen.getByTestId("policy-target-input") as HTMLInputElement).value,
    ).toBe("");
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-websites"));
    fireEvent.click(screen.getByTestId("permissions-edit-p-site"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe("Allow site"),
    );
    expect(
      (screen.getByTestId("policy-host-input") as HTMLInputElement).value,
    ).toBe("example.com");
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    expect(screen.getByTestId("permissions-detail-websites")).toBeTruthy();
    fireEvent.click(screen.getByTestId("permissions-new-website-policy"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    expect(screen.getByTestId("permissions-detail-websites")).toBeTruthy();
  });

  it("keeps every detail empty state actionable", async () => {
    stubPermissionsFetch({
      overview: overviewFixture({ populated: false }),
      domains: [],
    });
    const onOpenTab = vi.fn();
    const onOpenLibrary = vi.fn();
    renderPanel({ onOpenTab, onOpenLibrary });

    await waitFor(() =>
      expect(screen.getByTestId("permissions-group-connectors")).toBeTruthy(),
    );

    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    fireEvent.click(screen.getByTestId("permissions-empty-action-connectors"));
    expect(onOpenTab).toHaveBeenCalledWith("connectors");
    fireEvent.click(screen.getByTestId("permissions-empty-action-tool_policies"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-websites"));
    fireEvent.click(screen.getByTestId("permissions-empty-action-websites"));
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-spaces"));
    fireEvent.click(screen.getByTestId("permissions-empty-action-spaces"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-routines"));
    fireEvent.click(screen.getByTestId("permissions-empty-action-routines"));
    expect(onOpenTab).toHaveBeenCalledWith("notifications");
    fireEvent.click(screen.getByTestId("permissions-detail-back"));

    fireEvent.click(screen.getByTestId("permissions-group-direct_network"));
    expect(screen.getByTestId("permissions-empty-direct_network")).toBeTruthy();
    fireEvent.click(screen.getByTestId("permissions-empty-action-direct_network"));
    expect(document.activeElement).toBe(
      screen.getByTestId("passthrough-domain-input"),
    );
  });

  it("fits the Muse layout and detail pages inside a 390px viewport without overflow", async () => {
    await page.viewport(390, 844);
    stubPermissionsFetch({ overview: overviewFixture() });
    renderSettings();

    await waitFor(() =>
      expect(screen.getByTestId("permissions-overview")).toBeTruthy(),
    );
    const overview = screen.getByTestId("permissions-overview");
    const rect = overview.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(390);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );
    expect(overview.scrollWidth).toBeLessThanOrEqual(overview.clientWidth + 1);

    fireEvent.click(screen.getByTestId("permissions-group-direct_network"));
    await waitFor(() =>
      expect(screen.getByTestId("permissions-detail")).toBeTruthy(),
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );
    expect(screen.getByTestId("permissions-detail").scrollWidth).toBeLessThanOrEqual(
      screen.getByTestId("permissions-detail").clientWidth + 1,
    );
  });
});
