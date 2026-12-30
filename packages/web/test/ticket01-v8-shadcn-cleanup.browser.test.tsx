import { createRef, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AuditLogEntryDto,
  ConnectorPermissionsDto,
  GoogleWorkspaceConnectorDto,
  PolicyDto,
} from "@muse/shared";
import type { PolicyFormState } from "../src/hooks/use-sentinel";
import { LocaleProvider } from "../src/lib/i18n";
import { FieldGroup, FormField } from "../src/components/ui/form-field";
import { Input } from "../src/components/ui/input";
import { GoogleOAuthGuide } from "../src/components/connectors/google-oauth-card";
import { GooglePermissionsCard } from "../src/components/connectors/google-permissions-card";
import { McpConnectorPanel } from "../src/components/connectors/mcp-connector-panel";
import { SentinelPoliciesPanel } from "../src/components/sentinel/sentinel-policies-panel";
import { SentinelAuditPanel } from "../src/components/sentinel/sentinel-audit-panel";
import { SentinelApprovalsPanel } from "../src/components/sentinel/sentinel-approvals-panel";
import { PermissionsPolicyEditorPage } from "../src/components/settings/permissions/permissions-policy-editor-page";
import { DocumentEditor } from "../src/components/common/document-editor";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const NOW = "2026-12-18T10:00:00.000Z";

const GOOGLE_CONNECTOR: GoogleWorkspaceConnectorDto = {
  id: "google",
  name: "Google Workspace",
  configured: true,
  connected: false,
  needsReauth: false,
  status: "disconnected",
  clientIdMasked: "1234-***.apps.googleusercontent.com",
  redirectUri: "http://localhost/api/connectors/google/callback",
  accountEmail: null,
  scopes: [],
  connectedAt: null,
  accessTokenExpiresAt: null,
  lastRefreshAt: null,
  lastError: null,
};

const PERMISSIONS: ConnectorPermissionsDto = {
  gmail: { read: "allow", write: "ask" },
  calendar: { read: "allow", write: "deny" },
};

const POLICY: PolicyDto = {
  id: "policy-allow",
  name: "Allow Gmail read",
  effect: "allow",
  target: "gmail",
  connector: "gmail",
  action: "list_messages",
  host: null,
  method: null,
  path: "/api/gmail/*",
  description: null,
  enabled: true,
  priority: 10,
  createdAt: NOW,
  updatedAt: NOW,
};

const EMPTY_FORM: PolicyFormState = {
  name: "",
  effect: "ask",
  target: "",
  connector: "",
  action: "",
  host: "",
  method: "",
  path: "",
  description: "",
  enabled: true,
};

const AUDIT_ENTRY: AuditLogEntryDto = {
  id: 1,
  threadId: "main",
  runId: "run-1",
  toolCallId: null,
  toolName: "gmail_list_messages",
  actionKind: "connector",
  target: "gmail",
  method: "list_messages",
  path: null,
  params: {},
  decision: "allow",
  source: "default",
  policyId: null,
  policyName: null,
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
  reason: "Default: allow",
  reasonCode: null,
  reasonParams: null,
  createdAt: NOW,
};

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 v8 shadcn cleanup — connectors and form primitives", () => {
  it("renders FieldGroup columns and wires FormField labels to connector controls", async () => {
    render(
      <LocaleProvider>
        <FieldGroup columns={2} data-testid="field-group-example">
          <FormField label="Example" htmlFor="example-input">
            <Input id="example-input" />
          </FormField>
        </FieldGroup>
      </LocaleProvider>,
    );
    const group = screen.getByTestId("field-group-example");
    expect(group.className).toContain("grid");
    expect(group.className).toContain("sm:grid-cols-2");
    expect(
      screen.getByText("Example").closest("label")?.getAttribute("for"),
    ).toBe("example-input");

    const onClientIdChange = vi.fn();
    const onClientSecretChange = vi.fn();
    const onRedirectUriChange = vi.fn();
    const onSubmit = vi.fn();

    render(
      <LocaleProvider>
        <GoogleOAuthGuide
          connector={GOOGLE_CONNECTOR}
          redirectUri={GOOGLE_CONNECTOR.redirectUri}
          clientId="client-id"
          clientSecret="client-secret"
          busy={null}
          onClientIdChange={onClientIdChange}
          onClientSecretChange={onClientSecretChange}
          onRedirectUriChange={onRedirectUriChange}
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );

    const clientId = screen.getByTestId("google-client-id-input");
    expect(screen.getByLabelText("Google OAuth Client ID")).toBe(clientId);
    expect(clientId.parentElement?.className).not.toContain("space-y");
    fireEvent.change(clientId, { target: { value: "new-client" } });
    expect(onClientIdChange).toHaveBeenCalledWith("new-client");

    const onPermissionChange = vi.fn();
    render(
      <LocaleProvider>
        <GooglePermissionsCard
          permissions={PERMISSIONS}
          busy={null}
          onPermissionChange={onPermissionChange}
        />
      </LocaleProvider>,
    );

    const gmailReadLabel = screen.getByText("Gmail read");
    expect(gmailReadLabel.closest("label")?.getAttribute("for")).toBe(
      "connector-permission-gmail-read",
    );
    const gmailRead = screen.getByTestId("connector-permission-gmail-read");
    expect(gmailRead.parentElement?.className).not.toContain("space-y");
    fireEvent.change(gmailRead, { target: { value: "deny" } });
    expect(onPermissionChange).toHaveBeenCalledWith("gmail", "read", "deny");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/connectors/mcp") {
          return jsonResponse({ servers: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <McpConnectorPanel />
      </LocaleProvider>,
    );
    const mcpNameLabel = screen.getByText("Name");
    expect(mcpNameLabel.closest("label")?.getAttribute("for")).toBe(
      "mcp-name-input",
    );
    await waitFor(() => expect(screen.getByTestId("mcp-server-list")).toBeTruthy());
  });
});

describe("Ticket 01 v8 shadcn cleanup — Sentinel extracted panels", () => {
  it("toggles the policy form with Checkbox and renders shared Button and Badge primitives", async () => {
    const onFormPatch = vi.fn();
    const onToggleEnabled = vi.fn();
    const formRef = createRef<HTMLFormElement>();

    function SentinelPoliciesHarness() {
      const [form, setForm] = useState<PolicyFormState>(EMPTY_FORM);
      return (
        <SentinelPoliciesPanel
          policies={[POLICY]}
          loading={false}
          form={form}
          editingId={null}
          busy={false}
          formRef={formRef}
          onFormPatch={(patch) => {
            onFormPatch(patch);
            setForm((current) => ({ ...current, ...patch }));
          }}
          onSubmit={() => undefined}
          onResetForm={() => undefined}
          onEdit={() => undefined}
          onDelete={() => undefined}
          onMove={() => undefined}
          onToggleEnabled={onToggleEnabled}
        />
      );
    }

    render(
      <LocaleProvider>
        <SentinelPoliciesHarness />
      </LocaleProvider>,
    );

    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    const enabledLabel = within(screen.getByTestId("sentinel-policy-form")).getByText(
      "Enabled",
    );
    expect(enabledLabel.closest("label")?.getAttribute("for")).toBe(
      "policy-enabled-input",
    );
    const checkbox = screen.getByRole("checkbox", { name: "Enabled" });
    expect(checkbox.tagName).toBe("BUTTON");
    expect(checkbox.id).toBe("policy-enabled-input");
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(checkbox);
    expect(onFormPatch).toHaveBeenCalledWith({ enabled: false });
    await waitFor(() =>
      expect(checkbox.getAttribute("aria-checked")).toBe("false"),
    );

    const policyCard = screen.getByTestId("policy-card");
    const effectBadge = within(policyCard).getByText("Allow");
    expect(effectBadge.tagName).toBe("SPAN");
    expect(effectBadge.className).toContain("text-caption-2");
    expect(effectBadge.className).toContain("text-text-success");

    const toggle = screen.getByTestId("policy-toggle-enabled");
    expect(toggle.className).toContain("focus-visible:ring-2");
    fireEvent.click(toggle);
    expect(onToggleEnabled).toHaveBeenCalledWith(POLICY);

    const moveUp = screen.getByTestId("policy-move-up");
    const moveIcon = moveUp.querySelector("svg");
    expect(moveIcon).toBeTruthy();
    expect(moveIcon?.getAttribute("class") ?? "").not.toContain("size-3.5");
    expect(Math.round(moveIcon!.getBoundingClientRect().width)).toBe(14);
  });

  it("renders EmptyState and semantic Badges in the Sentinel audit and approvals panels", () => {
    const filters = {
      decision: "",
      source: "",
      reasonCode: "",
      target: "",
      runId: "",
      from: "",
      to: "",
    };
    const { rerender } = render(
      <LocaleProvider>
        <SentinelAuditPanel
          audit={{ entries: [], total: 0 }}
          filters={filters}
          onFiltersChange={() => undefined}
          onApplyFilters={() => undefined}
          onQuickFilterSource={() => undefined}
          onResetFilters={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("sentinel-audit-empty").textContent).toContain(
      "No audit entries match these filters.",
    );

    rerender(
      <LocaleProvider>
        <SentinelAuditPanel
          audit={{ entries: [AUDIT_ENTRY], total: 1 }}
          filters={filters}
          onFiltersChange={() => undefined}
          onApplyFilters={() => undefined}
          onQuickFilterSource={() => undefined}
          onResetFilters={() => undefined}
        />
      </LocaleProvider>,
    );
    const auditEntry = screen.getByTestId("audit-entry");
    const decisionBadge = within(auditEntry).getByText("Allow");
    expect(decisionBadge.className).toContain("text-caption-2");
    expect(decisionBadge.className).toContain("text-text-success");

    render(
      <LocaleProvider>
        <SentinelApprovalsPanel
          pendingApprovals={[]}
          approvalHistory={[]}
          approvalPendingId={null}
          revokingApprovalId={null}
          onDecide={async () => true}
          onRevoke={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("sentinel-approval-history-empty").textContent,
    ).toContain("No approval history yet");
  });
});

describe("Ticket 01 v8 shadcn cleanup — inline permissions editor and document layout", () => {
  it("renders PermissionsPolicyEditorPage inline without a nested dialog and cleans the document column layout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/sentinel/policies") {
          return jsonResponse({ policies: [] });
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
    const onClose = vi.fn();
    render(
      <LocaleProvider>
        <PermissionsPolicyEditorPage
          title="Edit policy"
          prefill={{ nonce: 1, mode: "new" }}
          onClose={onClose}
        />
      </LocaleProvider>,
    );
    const editor = screen.getByTestId("permissions-policy-editor");
    expect(editor.getAttribute("role")).not.toBe("dialog");
    expect(
      screen.getByTestId("permissions-policy-editor-title").textContent,
    ).toBe("Edit policy");
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    expect(onClose).toHaveBeenCalledTimes(1);

    render(
      <LocaleProvider>
        <DocumentEditor
          documentKey="notes.md"
          revision={0}
          title="notes.md"
          value="# Notes"
          dirty={false}
          saving={false}
          onChange={() => undefined}
          onSave={() => undefined}
          onRevert={() => undefined}
          onDownload={() => undefined}
          onDelete={() => undefined}
          onBack={() => undefined}
        />
      </LocaleProvider>,
    );
    const classes = screen.getByTestId("document-column").className.split(/\s+/);
    expect(classes).not.toContain("sm:grid");
    expect(classes).not.toContain("sm:grid-cols-1");
  });
});
