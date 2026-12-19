import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type {
  ApprovalDto,
  PolicyDto,
  WebsiteCredentialDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { useWebsiteCredentials } from "../src/hooks/use-website-credentials";
import { useBrowserThumbnail } from "../src/hooks/use-browser-thumbnail";
import { SecureCredentialStorage } from "../src/components/settings/secure-credential-storage";
import { ApprovalCard } from "../src/components/approval-card";
import {
  BrowserSettingsPanel,
  PermissionsSettingsPanel,
} from "../src/components/settings/settings-panels";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CREDENTIAL: WebsiteCredentialDto = {
  id: "cred-1",
  url: "https://accounts.example.com/login",
  host: "accounts.example.com",
  name: "Example Account",
  username: "owner@example.com",
  createdAt: "2026-07-01T09:00:00.000Z",
  updatedAt: "2026-07-01T09:00:00.000Z",
};

function approvalFixture(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "web_request",
    actionKind: "http",
    target: "example.com",
    method: "POST",
    path: "/submit",
    params: { to: "friend@example.com", subject: "Weekend plan" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "向 example.com 提交表单",
    humanDescription: "Phoenix 想要向 example.com 提交表单。",
    iconKind: "web",
    createdAt: "2026-07-01T09:00:00.000Z",
    expiresAt: "2026-07-02T09:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

describe("SecureCredentialStorage pure UI component", () => {
  const baseProps = {
    credentials: [CREDENTIAL],
    loading: false,
    form: {
      url: "https://accounts.example.com/login",
      name: "Example Account",
      username: "owner@example.com",
      password: "secret-pass",
    },
    editingId: null as string | null,
    showFormPassword: false,
    busy: false,
    revealingId: null as string | null,
    revealed: {} as Record<string, string>,
    notice: null,
    onFieldChange: vi.fn(),
    onToggleShowFormPassword: vi.fn(),
    onSubmit: vi.fn(),
    onCancelEdit: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onToggleReveal: vi.fn(),
  };

  it("renders the grouped 网址/名称/账号/密码 form matching the reference with 取消/添加 buttons", () => {
    render(
      <LocaleProvider>
        <SecureCredentialStorage {...baseProps} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("secure-credential-storage")).toBeTruthy();
    expect(screen.getByText("安全凭证存储空间")).toBeTruthy();
    for (const label of ["网址", "名称", "账号", "密码"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    const password = screen.getByTestId(
      "website-credential-password",
    ) as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(screen.getByTestId("website-credential-password-toggle")).toBeTruthy();
    expect(screen.getByTestId("website-credential-cancel").textContent).toBe("取消");
    expect(screen.getByTestId("website-credential-submit").textContent).toBe("添加");

    fireEvent.click(screen.getByTestId("website-credential-password-toggle"));
    expect(baseProps.onToggleShowFormPassword).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("website-credential-cancel"));
    expect(baseProps.onCancelEdit).toHaveBeenCalledTimes(1);
    fireEvent.submit(screen.getByTestId("website-credential-form"));
    expect(baseProps.onSubmit).toHaveBeenCalledTimes(1);
  });

  it("supports editing, saved rows, reveal, edit and delete callbacks", () => {
    const onToggleReveal = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SecureCredentialStorage
          {...baseProps}
          editingId="cred-1"
          showFormPassword
          revealed={{ "cred-1": "secret-pass" }}
          onToggleReveal={onToggleReveal}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("website-credential-submit").textContent).toBe("保存");
    const password = screen.getByTestId(
      "website-credential-password",
    ) as HTMLInputElement;
    expect(password.type).toBe("text");
    expect(screen.getByTestId("website-credential-revealed-password").textContent).toBe(
      "secret-pass",
    );
    fireEvent.click(screen.getByTestId("website-credential-reveal"));
    fireEvent.click(screen.getByTestId("website-credential-edit"));
    fireEvent.click(screen.getByTestId("website-credential-delete"));
    expect(onToggleReveal).toHaveBeenCalledWith(CREDENTIAL);
    expect(onEdit).toHaveBeenCalledWith(CREDENTIAL);
    expect(onDelete).toHaveBeenCalledWith(CREDENTIAL);

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          {...baseProps}
          credentials={[]}
          onToggleReveal={onToggleReveal}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText("还没有保存的网站凭证。")).toBeTruthy();
  });
});

describe("ApprovalCard HITL 5-tier and Sensitive Write preview", () => {
  it("offers once/task/site/always scopes for normal approvals", async () => {
    const onDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard approval={approvalFixture()} pending={false} onDecide={onDecide} />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("approval-remember")).toBeNull();
    fireEvent.click(screen.getByTestId("approval-approve"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "once",
      }),
    );
    fireEvent.click(screen.getByTestId("approval-allow-task"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "task",
      }),
    );
    fireEvent.click(screen.getByTestId("approval-allow-site"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "site",
      }),
    );
    fireEvent.click(screen.getByTestId("approval-allow-always"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "always",
      }),
    );
  });

  it("shows a structured high-risk preview for Sensitive Write, hides Always allow and raw JSON", () => {
    const onDecide = vi.fn(async () => true);
    render(
      <LocaleProvider>
        <ApprovalCard
          approval={approvalFixture({
            toolName: "browser_fill_credential",
            actionKind: "tool",
            target: "browser",
            method: "browser_fill_credential",
            site: null,
            params: { credentialId: "cred-1" },
            riskLevel: "sensitive_write",
            riskCategory: "credential_fill",
            canAlwaysAllow: false,
            humanTitle: "使用安全凭证填写登录表单",
            humanDescription: "Phoenix 想要使用安全存储中的网站凭证自动填写账号与密码。",
          })}
          pending={false}
          onDecide={onDecide}
        />,
      </LocaleProvider>,
    );
    expect(screen.getByTestId("approval-risk-preview")).toBeTruthy();
    expect(screen.getByTestId("approval-risk-badge").textContent).toContain(
      "敏感写操作",
    );
    expect(screen.getByTestId("approval-risk-category").textContent).toContain(
      "凭据自动填充",
    );
    expect(screen.queryByTestId("approval-params")).toBeNull();
    expect(screen.queryByTestId("approval-allow-always")).toBeNull();
    expect(screen.queryByTestId("approval-allow-site")).toBeNull();
    expect(screen.getByTestId("approval-always-disabled-note")).toBeTruthy();
    expect(screen.getByTestId("approval-risk-preview").textContent).toContain(
      "使用安全凭证填写登录表单",
    );
  });
});

describe("useWebsiteCredentials domain hook", () => {
  it("loads, creates, reveals, edits and deletes website credentials through the API", async () => {
    let credentials: WebsiteCredentialDto[] = [];
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url === "/api/credentials" && method === "GET") {
          return jsonResponse({ credentials });
        }
        if (url === "/api/credentials" && method === "POST") {
          credentials = [CREDENTIAL];
          return jsonResponse({ credential: CREDENTIAL }, 201);
        }
        if (url === "/api/credentials/cred-1/reveal" && method === "POST") {
          return jsonResponse({ credentialId: "cred-1", password: "secret-pass" });
        }
        if (url === "/api/credentials/cred-1" && method === "PUT") {
          credentials = [{ ...CREDENTIAL, username: "new@example.com" }];
          return jsonResponse({ credential: credentials[0] });
        }
        if (url === "/api/credentials/cred-1" && method === "DELETE") {
          credentials = [];
          return new Response(null, { status: 204 });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const { result } = renderHook(() => useWebsiteCredentials(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.credentials).toEqual([]);

    act(() => {
      result.current.setField("url", CREDENTIAL.url);
      result.current.setField("name", CREDENTIAL.name);
      result.current.setField("username", CREDENTIAL.username);
      result.current.setField("password", "secret-pass");
    });
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.credentials).toEqual([CREDENTIAL]);
    expect(result.current.notice?.kind).toBe("ok");

    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBe("secret-pass");
    await act(async () => {
      await result.current.toggleReveal(CREDENTIAL);
    });
    expect(result.current.revealed["cred-1"]).toBeUndefined();

    act(() => result.current.startEdit(CREDENTIAL));
    expect(result.current.editingId).toBe("cred-1");
    act(() => result.current.setField("username", "new@example.com"));
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.credentials[0]?.username).toBe("new@example.com");

    await act(async () => {
      await result.current.remove({ ...CREDENTIAL, username: "new@example.com" });
    });
    expect(result.current.credentials).toEqual([]);
    expect(
      calls.some((call) => call.url === "/api/credentials/cred-1/reveal"),
    ).toBe(true);
  });
});

describe("BrowserSettingsPanel backend-backed permissions", () => {
  it("loads the persisted 5-item matrix, updates it via API and clears cookies without resetting workspace", async () => {
    let permissions = {
      visit: "allow",
      form: "ask",
      download: "allow",
      upload: "ask",
      credentials: "ask",
    };
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return jsonResponse({ permissions });
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const patch = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
          permissions = { ...permissions, ...patch };
          return jsonResponse({ permissions });
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          return jsonResponse({ cleared: true });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <BrowserSettingsPanel />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(
        (screen.getByTestId("browser-permission-form") as HTMLSelectElement).value,
      ).toBe("ask"),
    );
    fireEvent.change(screen.getByTestId("browser-permission-visit"), {
      target: { value: "deny" },
    });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/settings/browser-permissions",
        ),
      ).toBe(true),
    );
    expect(
      (screen.getByTestId("browser-permission-visit") as HTMLSelectElement).value,
    ).toBe("deny");

    fireEvent.click(screen.getByTestId("browser-clear-cookies"));
    expect(screen.getByTestId("browser-clear-cookies-confirm")).toBeTruthy();
    const confirmBar = screen.getByTestId("browser-clear-cookies-confirm");
    const confirmButtons = confirmBar.querySelectorAll("button");
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/browser/clear-cookies",
        ),
      ).toBe(true),
    );
    expect(screen.getByTestId("browser-settings-notice").textContent).toContain(
      "浏览器 Cookie 与站点存储已清除",
    );
  });
});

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

function permissionsOverviewFixture(options: { withToolPolicies?: boolean } = {}) {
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
        count: options.withToolPolicies ? 1 : 0,
        items: options.withToolPolicies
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
        count: 1,
        items: [
          {
            id: "d1",
            name: "direct.example.com",
            detail: null,
            effect: "allow",
            kind: "direct_network",
            referenceId: "d1",
          },
        ],
      },
    ],
  };
}

function stubPermissionsFetch(options: {
  overview: ReturnType<typeof permissionsOverviewFixture>;
  policies?: PolicyDto[];
  calls?: Array<{ method: string; url: string }>;
}) {
  let overview = options.overview;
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

describe("PermissionsSettingsPanel real grouped management list", () => {
  it("renders all eight effective groups with actionable metadata, deep links, empty CTAs and reset", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    stubPermissionsFetch({
      overview: permissionsOverviewFixture(),
      calls,
    });
    const onOpenTab = vi.fn();
    const onOpenLibrary = vi.fn();
    render(
      <LocaleProvider>
        <PermissionsSettingsPanel
          onOpenTab={onOpenTab}
          onOpenLibrary={onOpenLibrary}
        />
      </LocaleProvider>,
    );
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
    ).toContain("去设置");
    expect(
      screen.getByTestId("permissions-group-permission_presets").textContent,
    ).toContain("执行某些操作前询问");
    expect(
      screen.getByTestId("permissions-group-connectors").textContent,
    ).toContain("gmail (read)");
    expect(
      screen.getByTestId("permissions-group-connectors").textContent,
    ).toContain("默认权限");
    expect(screen.getByTestId("permissions-group-routines").textContent).toContain(
      "Morning report",
    );
    expect(
      screen.getByTestId("permissions-group-direct_network").textContent,
    ).toContain("direct.example.com");

    const spacesGroup = screen.getByTestId("permissions-group-spaces");
    expect(spacesGroup.textContent).toContain("暂无空间产物");
    const toolGroup = screen.getByTestId("permissions-group-tool_policies");
    expect(toolGroup.textContent).toContain("暂无工具策略，使用默认策略");

    fireEvent.click(screen.getByTestId("permissions-group-action-browser_permissions"));
    expect(onOpenTab).toHaveBeenLastCalledWith("browser");
    fireEvent.click(screen.getByTestId("permissions-open-browser:visit"));
    expect(onOpenTab).toHaveBeenLastCalledWith("browser");

    fireEvent.click(screen.getByTestId("permissions-group-action-connectors"));
    expect(onOpenTab).toHaveBeenLastCalledWith("connectors");
    fireEvent.click(screen.getByTestId("permissions-open-gmail:read"));
    expect(onOpenTab).toHaveBeenLastCalledWith("connectors");

    fireEvent.click(screen.getByTestId("permissions-group-action-routines"));
    expect(onOpenTab).toHaveBeenLastCalledWith("notifications");
    fireEvent.click(screen.getByTestId("permissions-open-r1"));
    expect(onOpenTab).toHaveBeenLastCalledWith("notifications");

    fireEvent.click(screen.getByTestId("permissions-group-action-spaces"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("permissions-empty-action-spaces"));
    expect(onOpenLibrary).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByTestId("permissions-group-action-permission_presets"),
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("connector-default-partial"),
    );

    fireEvent.click(screen.getByTestId("permissions-empty-action-tool_policies"));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByTestId("policy-name-input"),
      ),
    );

    expect(screen.queryByTestId("advanced-network-panel")).toBeNull();
    fireEvent.click(
      screen.getByTestId("permissions-group-action-direct_network"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("advanced-network-panel")).toBeTruthy(),
    );
    expect(document.activeElement).toBe(
      screen.getByTestId("passthrough-domain-input"),
    );

    fireEvent.click(screen.getByTestId("permissions-reset"));
    const confirm = screen.getByTestId("permissions-reset-confirm");
    const confirmButtons = confirm.querySelectorAll("button");
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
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

  it("prefills the Sentinel policy form when editing tool or website policies and clears it for new policies", async () => {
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
    stubPermissionsFetch({
      overview: permissionsOverviewFixture({ withToolPolicies: true }),
      policies,
    });
    render(
      <LocaleProvider>
        <PermissionsSettingsPanel />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("policy-card")).toHaveLength(2),
    );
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
    expect(
      (screen.getByTestId("policy-effect-select") as HTMLSelectElement).value,
    ).toBe("allow");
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
    expect(
      (screen.getByTestId("policy-target-input") as HTMLInputElement).value,
    ).toBe("");

    fireEvent.click(
      screen.getByTestId("permissions-group-action-tool_policies"),
    );
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe(""),
    );
    expect(
      (screen.getByTestId("policy-target-input") as HTMLInputElement).value,
    ).toBe("");
    expect(document.activeElement).toBe(
      screen.getByTestId("policy-name-input"),
    );
  });
});

describe("useBrowserThumbnail hook", () => {
  it("builds the authenticated thumbnail URL with cache busting and reports image failures", () => {
    const { result } = renderHook(() =>
      useBrowserThumbnail("run-42", true, 60_000),
    );
    expect(result.current.src).toContain("/api/browser/thumbnail");
    expect(result.current.src).toContain("runId=run-42");
    expect(result.current.failed).toBe(false);
    act(() => result.current.onError());
    expect(result.current.failed).toBe(true);
  });
});
