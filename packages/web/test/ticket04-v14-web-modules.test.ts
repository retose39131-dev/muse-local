import { describe, expect, it } from "vitest";
import type { McpServerDto, PolicyDto, SystemFileEntryDto } from "@muse/shared";
import { setCurrentLocale, translateText } from "../src/lib/i18n";
import {
  formatMcpCreateNotice,
  formatMcpDeleteNotice,
  formatMcpPolicyNotice,
  formatMcpRefreshNotice,
  formatMcpTestNotice,
  formatMcpToggleNotice,
  formatMcpUpdateNotice,
  mcpEffectLabel,
  removeMcpServerFromList,
  upsertMcpServerList,
} from "../src/lib/mcp-connector-status";
import {
  EMPTY_POLICY_FORM,
  buildPolicyPayload,
  policyToForm,
  reorderPolicyList,
} from "../src/hooks/use-sentinel-policies";
import {
  EMPTY_AUDIT_FILTERS,
  toSentinelAuditQuery,
} from "../src/hooks/use-sentinel-audit";
import { buildSystemFileMenuItems } from "../src/components/system-files/system-file-dialogs";

const en = (text: string, vars?: Record<string, string | number>) =>
  translateText("en", text, vars);
const zh = (text: string, vars?: Record<string, string | number>) =>
  translateText("zh-CN", text, vars);

function makeServer(overrides: Partial<McpServerDto> = {}): McpServerDto {
  return {
    id: "mcp-1",
    name: "Docs",
    transport: "http",
    url: "https://mcp.example.com",
    command: null,
    args: [],
    headerNames: ["Authorization"],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    lastCheckedAt: "2026-12-20T00:00:00.000Z",
    tools: [
      {
        name: "search",
        toolRef: "mcp:mcp-1:search",
        description: "Search docs",
        effect: "ask",
        inputSchema: { type: "object" },
      },
    ],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 04 v14 MCP connector status helpers", () => {
  it("maps policy effects to canonical display labels", () => {
    expect(mcpEffectLabel("allow")).toBe("Allow");
    expect(mcpEffectLabel("ask")).toBe("Ask");
    expect(mcpEffectLabel("deny")).toBe("Deny");
  });

  it("upserts and removes servers without mutating the source array", () => {
    const first = makeServer({ id: "mcp-1", name: "First" });
    const second = makeServer({ id: "mcp-2", name: "Second" });
    const original = [first, second];

    const prepended = makeServer({ id: "mcp-3", name: "Third" });
    const withNew = upsertMcpServerList(original, prepended);
    expect(withNew.map((s) => s.id)).toEqual(["mcp-3", "mcp-1", "mcp-2"]);
    expect(original.map((s) => s.id)).toEqual(["mcp-1", "mcp-2"]);

    const updated = makeServer({ id: "mcp-2", name: "Second Updated" });
    const withUpdate = upsertMcpServerList(original, updated);
    expect(withUpdate.map((s) => s.id)).toEqual(["mcp-1", "mcp-2"]);
    expect(withUpdate[1]?.name).toBe("Second Updated");
    expect(original[1]?.name).toBe("Second");

    const removed = removeMcpServerFromList(original, "mcp-1");
    expect(removed.map((s) => s.id)).toEqual(["mcp-2"]);
    expect(original.map((s) => s.id)).toEqual(["mcp-1", "mcp-2"]);
  });

  it("formats create, update, test, toggle, refresh, delete and policy notices in en and zh-CN", () => {
    setCurrentLocale("en");
    const connected = makeServer({ name: "Docs", status: "connected" });
    const failedNoErr = makeServer({
      name: "Docs",
      status: "error",
      lastError: null,
    });
    const failedWithErr = makeServer({
      name: "Docs",
      status: "error",
      lastError: "Connection refused",
    });

    expect(formatMcpCreateNotice(connected, en)).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" connected with 1 discovered tool(s).',
    });
    expect(formatMcpCreateNotice(failedNoErr, en)).toEqual({
      kind: "error",
      text: 'MCP server "Docs" saved but connection failed: unknown error',
    });
    expect(formatMcpCreateNotice(failedWithErr, en)).toEqual({
      kind: "error",
      text: 'MCP server "Docs" saved but connection failed: Connection refused',
    });

    expect(formatMcpUpdateNotice(connected, en)).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" updated.',
    });

    expect(
      formatMcpTestNotice(
        { ok: true, tools: connected.tools, error: null },
        en,
      ),
    ).toEqual({
      kind: "ok",
      text: "Connection test succeeded · 1 tool(s) discovered.",
    });
    expect(
      formatMcpTestNotice({ ok: false, tools: [], error: null }, en),
    ).toEqual({
      kind: "error",
      text: "Connection test failed: unknown error",
    });
    expect(
      formatMcpTestNotice({ ok: false, tools: [], error: "Timed out" }, en),
    ).toEqual({
      kind: "error",
      text: "Connection test failed: Timed out",
    });

    expect(formatMcpToggleNotice(connected, en)).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" enabled.',
    });
    expect(
      formatMcpToggleNotice(makeServer({ name: "Docs", enabled: false }), en),
    ).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" disabled and its tools unregistered.',
    });

    expect(formatMcpRefreshNotice(connected, en)).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" refreshed with 1 tool(s).',
    });
    expect(formatMcpRefreshNotice(failedNoErr, en)).toEqual({
      kind: "error",
      text: 'MCP server "Docs" refresh failed: unknown error',
    });
    expect(formatMcpRefreshNotice(failedWithErr, en)).toEqual({
      kind: "error",
      text: 'MCP server "Docs" refresh failed: Connection refused',
    });

    expect(formatMcpDeleteNotice("Docs", en)).toEqual({
      kind: "ok",
      text: 'MCP server "Docs" removed and its Vault secrets deleted.',
    });

    expect(formatMcpPolicyNotice({ name: "search", effect: "deny" }, en)).toEqual({
      kind: "ok",
      text: "Policy for search set to Deny.",
    });

    // Ensure zh-CN uses translated strings and non-empty text
    setCurrentLocale("zh-CN");
    const zhCreate = formatMcpCreateNotice(connected, zh);
    expect(zhCreate.kind).toBe("ok");
    expect(zhCreate.text).toContain("Docs");
    expect(zhCreate.text).toContain("1");
    expect(zhCreate.text).not.toBe(formatMcpCreateNotice(connected, en).text);

    const zhPolicy = formatMcpPolicyNotice({ name: "search", effect: "allow" }, zh);
    expect(zhPolicy.kind).toBe("ok");
    expect(zhPolicy.text).toContain("search");
    expect(zhPolicy.text).not.toBe(
      formatMcpPolicyNotice({ name: "search", effect: "allow" }, en).text,
    );

    const zhFail = formatMcpTestNotice({ ok: false, tools: [], error: null }, zh);
    expect(zhFail.kind).toBe("error");
    expect(zhFail.text).not.toBe(
      formatMcpTestNotice({ ok: false, tools: [], error: null }, en).text,
    );

    setCurrentLocale("en");
  });
});

function makePolicy(overrides: Partial<PolicyDto> = {}): PolicyDto {
  return {
    id: "pol-1",
    name: "Allow Docs",
    effect: "allow",
    priority: 1,
    target: null,
    connector: "http",
    action: "GET",
    host: "docs.example.com",
    method: "GET",
    path: "/api/*",
    description: null,
    enabled: true,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 04 v14 Sentinel policy and audit helpers", () => {
  it("exposes EMPTY_POLICY_FORM and maps PolicyDto nullable fields cleanly in policyToForm", () => {
    expect(EMPTY_POLICY_FORM).toEqual({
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
    });

    const form = policyToForm(
      makePolicy({
        name: "Block POST",
        effect: "deny",
        target: null,
        connector: null,
        action: null,
        host: "evil.example",
        method: "POST",
        path: null,
        description: null,
        enabled: false,
      }),
    );
    expect(form).toEqual({
      name: "Block POST",
      effect: "deny",
      target: "",
      connector: "",
      action: "",
      host: "evil.example",
      method: "POST",
      path: "",
      description: "",
      enabled: false,
    });
  });

  it("trims strings and normalizes empty optional fields to null in buildPolicyPayload", () => {
    expect(
      buildPolicyPayload({
        name: "  Docs  ",
        effect: "ask",
        target: "   ",
        connector: " mcp ",
        action: "",
        host: " example.com ",
        method: "  ",
        path: " /v1/* ",
        description: "  Notes ",
        enabled: true,
      }),
    ).toEqual({
      name: "Docs",
      effect: "ask",
      target: null,
      connector: "mcp",
      action: null,
      host: "example.com",
      method: null,
      path: "/v1/*",
      description: "Notes",
      enabled: true,
    });
  });

  it("reorders policies immutably and returns null when out of bounds", () => {
    const a = makePolicy({ id: "a" });
    const b = makePolicy({ id: "b" });
    const c = makePolicy({ id: "c" });
    const list = [a, b, c];

    expect(reorderPolicyList(list, 0, -1)).toBeNull();
    expect(reorderPolicyList(list, 2, 1)).toBeNull();
    expect(reorderPolicyList(list, 1, -1)?.map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(reorderPolicyList(list, 1, 1)?.map((p) => p.id)).toEqual(["a", "c", "b"]);
    expect(list.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("exposes EMPTY_AUDIT_FILTERS and trims query bounds in toSentinelAuditQuery", () => {
    expect(EMPTY_AUDIT_FILTERS).toEqual({
      decision: "",
      source: "",
      reasonCode: "",
      target: "",
      runId: "",
      from: "",
      to: "",
    });

    expect(
      toSentinelAuditQuery({
        decision: "allow",
        source: "mcp",
        reasonCode: "POLICY_MATCH",
        target: "  example.com  ",
        runId: " run-99 ",
        from: " 2026-12-01 ",
        to: " 2026-12-28 ",
      }),
    ).toEqual({
      decision: "allow",
      source: "mcp",
      reasonCode: "POLICY_MATCH",
      target: "example.com",
      runId: "run-99",
      from: "2026-12-01",
      to: "2026-12-28",
    });
  });
});

function makeEntry(overrides: Partial<SystemFileEntryDto> = {}): SystemFileEntryDto {
  return {
    name: "notes.md",
    path: "notes.md",
    kind: "file",
    size: 128,
    updatedAt: "2026-12-20T00:00:00.000Z",
    description: null,
    editable: true,
    isCore: false,
    ...overrides,
  };
}

describe("Ticket 04 v14 buildSystemFileMenuItems", () => {
  it("returns an empty array for null or undefined entries", () => {
    expect(buildSystemFileMenuItems(null, en)).toEqual([]);
    expect(buildSystemFileMenuItems(undefined, en)).toEqual([]);
  });

  it("builds menu actions for regular files, core files, and directories in en and zh-CN", () => {
    const fileItems = buildSystemFileMenuItems(makeEntry(), en);
    expect(fileItems.map((i) => ({ id: i.id, label: i.label, disabled: i.disabled, danger: i.danger, testId: i.testId }))).toEqual([
      { id: "open", label: "Preview", disabled: undefined, danger: undefined, testId: "system-file-menu-open" },
      { id: "download", label: "Download", disabled: false, danger: undefined, testId: "system-file-menu-download" },
      { id: "delete", label: "Delete", disabled: false, danger: true, testId: "system-file-menu-delete" },
    ]);

    const coreItems = buildSystemFileMenuItems(makeEntry({ name: "SOUL.md", path: "SOUL.md", isCore: true }), en);
    expect(coreItems.find((i) => i.id === "download")?.disabled).toBe(false);
    expect(coreItems.find((i) => i.id === "delete")?.disabled).toBe(true);

    const dirItems = buildSystemFileMenuItems(makeEntry({ name: "logs", path: "logs", kind: "directory" }), en);
    expect(dirItems.find((i) => i.id === "open")?.label).toBe("Open");
    expect(dirItems.find((i) => i.id === "download")?.disabled).toBe(true);
    expect(dirItems.find((i) => i.id === "delete")?.disabled).toBe(true);

    const zhDirItems = buildSystemFileMenuItems(makeEntry({ name: "logs", path: "logs", kind: "directory" }), zh);
    expect(zhDirItems.find((i) => i.id === "open")?.label).toBe(zh("Open"));
    expect(zhDirItems.find((i) => i.id === "download")?.label).toBe(zh("Download"));
    expect(zhDirItems.find((i) => i.id === "delete")?.label).toBe(zh("Delete"));
  });
});
