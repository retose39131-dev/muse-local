import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApprovalDto, WebsiteCredentialDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { SecureCredentialStorage } from "../../src/components/settings/secure-credential-storage";
import { ApprovalCard } from "../../src/components/approval-card";
import { BrowserSettingsPanel } from "../../src/components/settings/settings-panels";

const CREDENTIAL: WebsiteCredentialDto = {
  id: "cred-1",
  url: "https://accounts.example.com/login",
  host: "accounts.example.com",
  name: "Example Account",
  username: "owner@example.com",
  createdAt: "2026-07-01T09:00:00.000Z",
  updatedAt: "2026-07-01T09:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 27 secure credential storage in a real browser", () => {
  it("renders the grouped frosted form, toggles password visibility and keeps pill actions", () => {
    const props = {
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
    const { rerender } = render(
      <LocaleProvider>
        <SecureCredentialStorage {...props} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("website-credential-form")).toBeTruthy();

    const password = screen.getByTestId(
      "website-credential-password",
    ) as HTMLInputElement;
    expect(password.type).toBe("password");
    fireEvent.click(screen.getByTestId("website-credential-password-toggle"));
    expect(props.onToggleShowFormPassword).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage {...props} showFormPassword />
      </LocaleProvider>,
    );
    expect(
      (screen.getByTestId("website-credential-password") as HTMLInputElement).type,
    ).toBe("text");

    expect(screen.getByTestId("website-credential-cancel")).toBeTruthy();
    expect(screen.getByTestId("website-credential-submit")).toBeTruthy();
    const row = screen.getByTestId("website-credential-row");
    expect(row.textContent).toContain("Example Account");
    expect(row.textContent).toContain("accounts.example.com");
    expect(row.textContent).toContain("owner@example.com");
  });

  it("renders a readable structured Sensitive Write preview without raw JSON or Always allow", () => {
    const approval: ApprovalDto = {
      id: "approval-risk",
      runId: "run-1",
      threadId: "main",
      toolCallId: "call-1",
      toolName: "browser_fill_credential",
      actionKind: "tool",
      target: "browser",
      method: "browser_fill_credential",
      path: null,
      params: { credentialId: "cred-1" },
      editedParams: null,
      status: "pending",
      decisionKind: "pending",
      decision: "pending",
      decisionScope: "once",
      riskLevel: "sensitive_write",
      riskCategory: "credential_fill",
      canAlwaysAllow: false,
      site: null,
      feedback: null,
      remember: false,
      policyId: null,
      policyRevoked: false,
      humanTitle: "使用安全凭证填写登录表单",
      humanDescription:
        "Phoenix 想要使用安全存储中的网站凭证自动填写账号与密码。",
      iconKind: "tool",
      createdAt: "2026-07-01T09:00:00.000Z",
      expiresAt: "2026-07-02T09:00:00.000Z",
      decidedAt: null,
    };
    render(
      <LocaleProvider>
        <ApprovalCard approval={approval} pending={false} onDecide={vi.fn(async () => true)} />
      </LocaleProvider>,
    );
    const preview = screen.getByTestId("approval-risk-preview");
    expect(preview.textContent).toContain("高风险审批预览");
    expect(preview.textContent).toContain("使用安全凭证填写登录表单");
    expect(screen.queryByTestId("approval-params")).toBeNull();
    expect(screen.queryByTestId("approval-allow-always")).toBeNull();
    expect(screen.getByTestId("approval-always-disabled-note")).toBeTruthy();
  });
});

describe("Ticket 27 browser settings cookies control in a real browser", () => {
  it("clears cookies via backend without issuing a workspace reset", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(`${init?.method ?? "GET"} ${url}`);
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
        if (url === "/api/browser/clear-cookies") {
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
      expect(screen.getByTestId("browser-permission-visit")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId("browser-clear-cookies"));
    const confirmBar = screen.getByTestId("browser-clear-cookies-confirm");
    const buttons = confirmBar.querySelectorAll("button");
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() =>
      expect(calls).toContain("POST /api/browser/clear-cookies"),
    );
    expect(calls.some((call) => call.includes("/api/sandbox/reset"))).toBe(false);
    await waitFor(() =>
      expect(screen.getByTestId("browser-settings-notice")).toBeTruthy(),
    );
  });
});
