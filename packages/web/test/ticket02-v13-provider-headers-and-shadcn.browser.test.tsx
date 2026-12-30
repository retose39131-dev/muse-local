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
import type {
  ApprovalDto,
  AuditLogEntryDto,
  ProviderStatus,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import {
  useCustomModelProviders,
  type ModelSettingsNotice,
} from "../src/hooks/use-custom-model-providers";
import { CustomProvidersPanel } from "../src/components/settings/custom-providers-panel";
import { SentinelAuditPanel } from "../src/components/sentinel/sentinel-audit-panel";
import { ApprovalHistoryItem } from "../src/components/common/approval-history-item";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const NOW = new Date("2026-12-18T12:00:00.000Z");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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
  updatedAt: "2026-12-18T10:00:00.000Z",
  models: ["gpt-4o"],
  defaultModel: "gpt-4o",
  supportsEmbedding: false,
};

function CustomProvidersHarness({
  providers,
}: {
  providers: ProviderStatus[];
}) {
  const [, setNotice] = useState<ModelSettingsNotice>(null);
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
      editingHeaderNames={controller.editingHeaderNames}
      clearCustomHeaders={controller.clearCustomHeaders}
      setClearCustomHeaders={controller.setClearCustomHeaders}
    />
  );
}

function stubProviderApi() {
  const updates: Array<{ method: string; url: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      if (
        url === `/api/settings/models/providers/${CUSTOM_PROVIDER.id}` &&
        method === "PUT"
      ) {
        const body =
          typeof init.body === "string" ? JSON.parse(init.body) : null;
        updates.push({ method, url, body });
        return jsonResponse({ provider: CUSTOM_PROVIDER });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return updates;
}

const FILTERS = {
  decision: "",
  source: "",
  reasonCode: "",
  target: "",
  runId: "",
  from: "",
  to: "",
};

const AUDIT_ENTRY: AuditLogEntryDto = {
  id: 1,
  createdAt: "2026-12-18T10:00:00.000Z",
  threadId: "main",
  runId: "run-1",
  toolCallId: null,
  toolName: "web_request",
  actionKind: "http",
  target: "example.com",
  method: "GET",
  path: "/docs",
  params: { page: 1 },
  decision: "allow",
  source: "default",
  policyId: null,
  policyName: null,
  reason: "Default: allow",
  reasonCode: null,
  reasonParams: null,
  approvalId: null,
  approvalStatus: null,
  approvalFeedback: null,
};

const APPROVAL: ApprovalDto = {
  id: "approval-1",
  runId: "run-1",
  threadId: "main",
  toolCallId: "call-1",
  toolName: "web_fetch",
  actionKind: "http",
  target: "example.com",
  method: "GET",
  path: "/data",
  params: { random: true },
  editedParams: null,
  status: "approved",
  decisionKind: "approved_always",
  decision: "approved_always",
  decisionScope: "always",
  riskLevel: "normal",
  riskCategory: null,
  canAlwaysAllow: true,
  site: "example.com",
  feedback: null,
  remember: true,
  policyId: "policy-1",
  policyRevoked: false,
  humanTitle: "Share data with example.com",
  humanDescription: "Muse wants to send a request to example.com.",
  iconKind: "web",
  createdAt: "2026-12-17T14:00:00.000Z",
  expiresAt: "2026-12-18T14:00:00.000Z",
  decidedAt: "2026-12-17T14:00:00.000Z",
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

describe("Ticket 02 v13 CustomProvidersPanel header preservation", () => {
  it("shows saved Vault header names and preserves or clears headers via Checkbox", async () => {
    const updates = stubProviderApi();
    render(
      <LocaleProvider>
        <CustomProvidersHarness providers={[CUSTOM_PROVIDER]} />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("custom-provider-edit"));
    const savedHeaders = await screen.findByText(
      /Saved Vault headers: X-Api-Key, X-Trace — leave blank to keep them\./,
    );
    expect(savedHeaders).toBeTruthy();

    const checkbox = screen.getByTestId("custom-provider-clear-headers");
    expect(checkbox.tagName).toBe("BUTTON");
    expect(checkbox.getAttribute("role")).toBe("checkbox");
    expect(checkbox.id).toBe("custom-provider-clear-headers");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(checkbox.hasAttribute("disabled")).toBe(false);
    const clearLabel = screen.getByText("Clear saved custom headers");
    expect(clearLabel.closest("label")?.getAttribute("for")).toBe(
      "custom-provider-clear-headers",
    );

    fireEvent.change(screen.getByTestId("custom-provider-name"), {
      target: { value: "Renamed Gateway" },
    });
    fireEvent.click(screen.getByTestId("custom-provider-submit"));
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]?.body).toEqual({
      name: "Renamed Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
    });
    expect(updates[0]?.body).not.toHaveProperty("headers");
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-clear-headers")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("custom-provider-edit"));
    const secondCheckbox = await screen.findByTestId(
      "custom-provider-clear-headers",
    );
    expect(secondCheckbox.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(secondCheckbox);
    await waitFor(() =>
      expect(secondCheckbox.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.click(screen.getByTestId("custom-provider-submit"));
    await waitFor(() => expect(updates).toHaveLength(2));
    expect(updates[1]?.body).toEqual({
      name: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
      headers: null,
    });
    await waitFor(() =>
      expect(screen.queryByTestId("custom-provider-clear-headers")).toBeNull(),
    );

    fireEvent.click(screen.getByTestId("custom-provider-edit"));
    const thirdCheckbox = await screen.findByTestId(
      "custom-provider-clear-headers",
    );
    fireEvent.click(thirdCheckbox);
    await waitFor(() =>
      expect(thirdCheckbox.getAttribute("aria-checked")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("custom-provider-headers"), {
      target: { value: "X-New: value" },
    });
    await waitFor(() => {
      expect(thirdCheckbox.getAttribute("aria-checked")).toBe("false");
      expect(thirdCheckbox.hasAttribute("disabled")).toBe(true);
    });
    fireEvent.click(screen.getByTestId("custom-provider-submit"));
    await waitFor(() => expect(updates).toHaveLength(3));
    expect(updates[2]?.body).toEqual({
      name: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
      headers: { "X-New": "value" },
    });
  });

  it("localizes saved-header note and clear checkbox in zh-CN", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    stubProviderApi();
    render(
      <LocaleProvider>
        <CustomProvidersHarness providers={[CUSTOM_PROVIDER]} />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("custom-provider-edit"));
    expect(
      await screen.findByText(
        "已保存的凭证库请求头：X-Api-Key, X-Trace —— 留空将保留它们。",
      ),
    ).toBeTruthy();
    expect(screen.getByText("清除已保存的自定义请求头")).toBeTruthy();
  });
});

describe("Ticket 02 v13 Sentinel and Approval shadcn/ui cleanup", () => {
  it("renders SentinelAuditPanel glass surfaces as Card primitives with zero CJK in English", () => {
    const onSimulateEntry = vi.fn();
    const { container } = render(
      <LocaleProvider>
        <SentinelAuditPanel
          audit={{ entries: [AUDIT_ENTRY], total: 1 }}
          filters={FILTERS}
          onFiltersChange={() => undefined}
          onApplyFilters={() => undefined}
          onQuickFilterSource={() => undefined}
          onResetFilters={() => undefined}
          onSimulateEntry={onSimulateEntry}
        />
      </LocaleProvider>,
    );

    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    expect(form?.className).toContain("rounded-16");
    expect(form?.className).toContain("bg-fill-secondary-elevated");
    expect(form?.className).toContain("text-text-primary");

    const entry = screen.getByTestId("audit-entry");
    expect(entry.tagName).toBe("ARTICLE");
    expect(entry.getAttribute("data-decision")).toBe("allow");
    expect(entry.getAttribute("data-run-id")).toBe("run-1");
    expect(entry.className).toContain("rounded-16");
    expect(entry.className).toContain("bg-fill-secondary-elevated");
    expect(entry.className).toContain("text-text-primary");

    expect(container.textContent ?? "").not.toMatch(CJK_RE);
    fireEvent.click(
      within(entry).getByTestId("audit-entry-simulate"),
    );
    expect(onSimulateEntry).toHaveBeenCalledWith(AUDIT_ENTRY);
  });

  it("renders ApprovalHistoryItem expanded controls as Button primitives and wires callbacks", () => {
    const onRevoke = vi.fn();
    const onParentClick = vi.fn();
    render(
      <LocaleProvider>
        <div onClick={onParentClick}>
          <ApprovalHistoryItem approval={APPROVAL} now={NOW} onRevoke={onRevoke} />
        </div>
      </LocaleProvider>,
    );

    const item = screen.getByTestId("approval-history-item");
    expect(item.textContent ?? "").not.toMatch(CJK_RE);

    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    expect(screen.getByTestId("approval-history-details").textContent).toContain(
      '"random": true',
    );

    const hideButton = screen.getByRole("button", {
      name: "Hide approval details",
    });
    expect(hideButton.tagName).toBe("BUTTON");
    expect(hideButton.className).toContain("rounded-full");
    expect(hideButton.className).toContain("focus-visible:ring-2");
    expect(hideButton.getAttribute("aria-label")).toBeNull();
    fireEvent.click(hideButton);
    expect(screen.queryByTestId("approval-history-details")).toBeNull();

    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    const revokeButton = screen.getByTestId("approval-history-revoke");
    expect(revokeButton.tagName).toBe("BUTTON");
    expect(revokeButton.className).toContain("rounded-full");
    expect(revokeButton.className).toContain("bg-fill-secondary-elevated");
    onParentClick.mockClear();
    fireEvent.click(revokeButton);
    expect(onRevoke).toHaveBeenCalledWith("approval-1");
    expect(onParentClick).not.toHaveBeenCalled();
  });
});
