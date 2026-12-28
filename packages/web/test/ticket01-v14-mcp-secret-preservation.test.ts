import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { McpServerDto } from "@muse/shared";
import { LocaleProvider, translateText, type Translate } from "../src/lib/i18n";
import { useMcpConnectors } from "../src/hooks/use-mcp-connectors";
import {
  buildMcpServerCreateRequest,
  buildMcpServerUpdateRequest,
  parseMcpArgsInput,
  parseMcpEnvInput,
  parseMcpHeadersInput,
  validateMcpServerDraft,
  type McpServerDraftInput,
} from "../src/lib/mcp-connector-draft";

const en: Translate = (key, vars) => translateText("en", key, vars);
const zh: Translate = (key, vars) => translateText("zh-CN", key, vars);

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const REMOTE_SERVER: McpServerDto = {
  id: "mcp-1",
  name: "Remote Notes",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  command: null,
  args: [],
  headerNames: ["Authorization"],
  envNames: [],
  enabled: false,
  status: "disconnected",
  lastError: null,
  serverName: null,
  serverVersion: null,
  protocolVersion: null,
  restartCount: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  tools: [],
};

const STDIO_SERVER: McpServerDto = {
  ...REMOTE_SERVER,
  id: "mcp-2",
  name: "Local Notes",
  transport: "stdio",
  url: null,
  command: "node",
  args: ["server.mjs"],
  headerNames: [],
  envNames: ["MCP_TOKEN"],
};

const HTTP_DRAFT: McpServerDraftInput = {
  editingId: "mcp-1",
  name: "Remote Notes",
  transport: "http",
  url: "https://mcp.example.com/mcp",
  headersText: "",
  command: "",
  argsText: "",
  envText: "",
  clearHeaders: false,
  clearEnv: false,
};

const STDIO_DRAFT: McpServerDraftInput = {
  editingId: "mcp-2",
  name: "Local Notes",
  transport: "stdio",
  url: "",
  headersText: "",
  command: "node",
  argsText: "server.mjs",
  envText: "",
  clearHeaders: false,
  clearEnv: false,
};

describe("Ticket 01 v14 MCP draft parsing", () => {
  it("parses header lines and JSON objects while rejecting malformed lines and empty keys", () => {
    expect(parseMcpHeadersInput("  ", en)).toEqual({});
    expect(
      parseMcpHeadersInput(
        "Authorization: Bearer abc\n\nX-Trace: 1",
        en,
      ),
    ).toEqual({
      Authorization: "Bearer abc",
      "X-Trace": "1",
    });
    expect(
      parseMcpHeadersInput('{"Authorization":"Bearer json-token"}', en),
    ).toEqual({ Authorization: "Bearer json-token" });

    expect(() => parseMcpHeadersInput("MissingColon", en)).toThrow(
      "Each header line must use Name: Value format",
    );
    expect(() => parseMcpHeadersInput(": empty-key", zh)).toThrow(
      "每行请求头必须使用 名称: 值 格式",
    );
    expect(() => parseMcpHeadersInput('["not", "an", "object"]', en)).toThrow(
      "Headers JSON must be an object",
    );
    expect(() => parseMcpHeadersInput('{"X-Count": 3}', en)).toThrow(
      "Header X-Count must be a string",
    );
  });

  it("parses environment lines and JSON objects while rejecting malformed lines and empty keys", () => {
    expect(parseMcpEnvInput("  ", en)).toEqual({});
    expect(
      parseMcpEnvInput("MCP_TOKEN=abc\n\nFOO=bar=baz", en),
    ).toEqual({
      MCP_TOKEN: "abc",
      FOO: "bar=baz",
    });
    expect(
      parseMcpEnvInput('{"MCP_TOKEN":"json-token"}', en),
    ).toEqual({ MCP_TOKEN: "json-token" });

    expect(() => parseMcpEnvInput("MISSING_EQUALS", en)).toThrow(
      "Each environment line must use KEY=VALUE format",
    );
    expect(() => parseMcpEnvInput("=empty-key", zh)).toThrow(
      "每行环境变量必须使用 KEY=VALUE 格式",
    );
    expect(() => parseMcpEnvInput('["not", "an", "object"]', en)).toThrow(
      "Environment JSON must be an object",
    );
    expect(() => parseMcpEnvInput('{"MCP_TOKEN": 3}', en)).toThrow(
      "Environment value for MCP_TOKEN must be a string",
    );
  });

  it("parses newline or JSON array arguments", () => {
    expect(parseMcpArgsInput("", en)).toEqual([]);
    expect(parseMcpArgsInput(" server.mjs \n\n--port 3000\n", en)).toEqual([
      "server.mjs",
      "--port 3000",
    ]);
    expect(parseMcpArgsInput('["server.mjs","--stdio"]', en)).toEqual([
      "server.mjs",
      "--stdio",
    ]);
    expect(() => parseMcpArgsInput("[1, 2]", en)).toThrow(
      "Arguments JSON must be an array of strings",
    );
  });
});

describe("Ticket 01 v14 MCP draft validation", () => {
  it("requires a name, remote URL or stdio command", () => {
    expect(
      validateMcpServerDraft({ ...HTTP_DRAFT, name: "  " }, en),
    ).toEqual({ ok: false, errorText: "Name is required." });
    expect(
      validateMcpServerDraft({ ...HTTP_DRAFT, name: "  " }, zh),
    ).toEqual({ ok: false, errorText: "名称必填。" });
    expect(
      validateMcpServerDraft({ ...HTTP_DRAFT, url: " " }, en),
    ).toEqual({
      ok: false,
      errorText: "Remote MCP servers require an HTTP or HTTPS URL",
    });
    expect(
      validateMcpServerDraft({ ...STDIO_DRAFT, command: " " }, en),
    ).toEqual({
      ok: false,
      errorText: "Local stdio MCP servers require a command",
    });
  });

  it("rejects malformed lines and empty JSON objects so edits never wipe Vault secrets", () => {
    expect(
      validateMcpServerDraft(
        { ...HTTP_DRAFT, headersText: "MalformedHeader" },
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "Each header line must use Name: Value format",
    });
    expect(
      validateMcpServerDraft({ ...HTTP_DRAFT, headersText: "{}" }, en),
    ).toEqual({
      ok: false,
      errorText: "Enter at least one header or use Clear saved auth headers.",
    });
    expect(
      validateMcpServerDraft({ ...HTTP_DRAFT, headersText: "{}" }, zh),
    ).toEqual({
      ok: false,
      errorText: "请至少填写一个请求头，或勾选清除已保存的认证请求头。",
    });
    expect(
      validateMcpServerDraft(
        { ...STDIO_DRAFT, envText: "MALFORMED_ENV" },
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "Each environment line must use KEY=VALUE format",
    });
    expect(
      validateMcpServerDraft({ ...STDIO_DRAFT, envText: "{}" }, en),
    ).toEqual({
      ok: false,
      errorText:
        "Enter at least one environment variable or use Clear saved environment secrets.",
    });
    expect(
      validateMcpServerDraft({ ...STDIO_DRAFT, envText: "{}" }, zh),
    ).toEqual({
      ok: false,
      errorText: "请至少填写一个环境变量，或勾选清除已保存的环境密钥。",
    });
  });

  it("returns normalized validated drafts with hasHeaders and hasEnv flags", () => {
    const remote = validateMcpServerDraft(
      {
        ...HTTP_DRAFT,
        name: "  Remote Notes  ",
        headersText: "Authorization: Bearer abc",
      },
      en,
    );
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    expect(remote.name).toBe("Remote Notes");
    expect(remote.headers).toEqual({ Authorization: "Bearer abc" });
    expect(remote.hasHeaders).toBe(true);
    expect(remote.hasEnv).toBe(false);
    expect(remote.clearHeaders).toBe(false);
    expect(remote.clearEnv).toBe(false);

    const stdio = validateMcpServerDraft(
      { ...STDIO_DRAFT, envText: "MCP_TOKEN=secret", clearEnv: true },
      en,
    );
    expect(stdio.ok).toBe(true);
    if (!stdio.ok) return;
    expect(stdio.args).toEqual(["server.mjs"]);
    expect(stdio.env).toEqual({ MCP_TOKEN: "secret" });
    expect(stdio.hasEnv).toBe(true);
    expect(stdio.hasHeaders).toBe(false);
    expect(stdio.clearEnv).toBe(true);
  });
});

describe("Ticket 01 v14 useMcpConnectors tri-state wiring", () => {
  it("tracks saved secret names, resets clear flags on replacement input, and sends null to clear", async () => {
    const updates: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const method = init.method ?? "GET";
        if (url === "/api/connectors/mcp" && method === "GET") {
          return jsonResponse({ servers: [REMOTE_SERVER, STDIO_SERVER] });
        }
        if (url.startsWith("/api/connectors/mcp/") && method === "PUT") {
          const body = JSON.parse(String(init.body ?? "{}")) as {
            name?: string;
            headers?: unknown;
            env?: unknown;
          };
          updates.push({ url, body });
          const base = url.includes("mcp-2") ? STDIO_SERVER : REMOTE_SERVER;
          return jsonResponse({
            server: {
              ...base,
              name: body.name ?? base.name,
              headerNames: body.headers === null ? [] : base.headerNames,
              envNames: body.env === null ? [] : base.envNames,
            },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const { result } = renderHook(() => useMcpConnectors(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.beginEdit(REMOTE_SERVER));
    expect(result.current.editingHeaderNames).toEqual(["Authorization"]);
    expect(result.current.clearHeaders).toBe(false);
    act(() => result.current.setClearHeaders(true));
    expect(result.current.clearHeaders).toBe(true);
    act(() => result.current.setHeadersText("Authorization: Bearer x"));
    expect(result.current.clearHeaders).toBe(false);
    act(() => result.current.setHeadersText(""));
    act(() => result.current.setClearHeaders(true));
    await act(async () => {
      await result.current.handleUpdate({ preventDefault() {} } as never);
    });
    expect(updates[0]).toEqual({
      url: "/api/connectors/mcp/mcp-1",
      body: {
        name: "Remote Notes",
        transport: "http",
        url: "https://mcp.example.com/mcp",
        headers: null,
      },
    });
    expect(result.current.editingHeaderNames).toEqual([]);
    expect(result.current.clearHeaders).toBe(false);

    act(() => result.current.beginEdit(STDIO_SERVER));
    expect(result.current.editingEnvNames).toEqual(["MCP_TOKEN"]);
    act(() => result.current.setClearEnv(true));
    expect(result.current.clearEnv).toBe(true);
    act(() => result.current.setEnvText("MCP_TOKEN=new"));
    expect(result.current.clearEnv).toBe(false);
    act(() => result.current.setEnvText(""));
    act(() => result.current.setClearEnv(true));
    await act(async () => {
      await result.current.handleUpdate({ preventDefault() {} } as never);
    });
    expect(updates[1]).toEqual({
      url: "/api/connectors/mcp/mcp-2",
      body: {
        name: "Local Notes",
        transport: "stdio",
        command: "node",
        args: ["server.mjs"],
        env: null,
      },
    });
    expect(result.current.editingEnvNames).toEqual([]);
    expect(result.current.clearEnv).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("Ticket 01 v14 MCP request builders preserve Vault secrets", () => {
  it("omits headers/env on update when blank and clear flag is false", () => {
    const remote = validateMcpServerDraft(HTTP_DRAFT, en);
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    const remoteRequest = buildMcpServerUpdateRequest(remote);
    expect(remoteRequest).toEqual({
      name: "Remote Notes",
      transport: "http",
      url: "https://mcp.example.com/mcp",
    });
    expect(remoteRequest).not.toHaveProperty("headers");

    const stdio = validateMcpServerDraft(STDIO_DRAFT, en);
    expect(stdio.ok).toBe(true);
    if (!stdio.ok) return;
    const stdioRequest = buildMcpServerUpdateRequest(stdio);
    expect(stdioRequest).toEqual({
      name: "Local Notes",
      transport: "stdio",
      command: "node",
      args: ["server.mjs"],
    });
    expect(stdioRequest).not.toHaveProperty("env");
  });

  it("sends null only when the explicit clear flag is set and no replacement was typed", () => {
    const remote = validateMcpServerDraft(
      { ...HTTP_DRAFT, clearHeaders: true },
      en,
    );
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    expect(buildMcpServerUpdateRequest(remote)).toEqual({
      name: "Remote Notes",
      transport: "http",
      url: "https://mcp.example.com/mcp",
      headers: null,
    });

    const stdio = validateMcpServerDraft(
      { ...STDIO_DRAFT, clearEnv: true },
      en,
    );
    expect(stdio.ok).toBe(true);
    if (!stdio.ok) return;
    expect(buildMcpServerUpdateRequest(stdio)).toEqual({
      name: "Local Notes",
      transport: "stdio",
      command: "node",
      args: ["server.mjs"],
      env: null,
    });
  });

  it("sends parsed replacement maps when secrets are entered", () => {
    const remote = validateMcpServerDraft(
      {
        ...HTTP_DRAFT,
        headersText: "X-Api-Key: replacement",
        clearHeaders: true,
      },
      en,
    );
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    expect(buildMcpServerUpdateRequest(remote)).toMatchObject({
      headers: { "X-Api-Key": "replacement" },
    });

    const stdio = validateMcpServerDraft(
      { ...STDIO_DRAFT, envText: "MCP_TOKEN=replacement", clearEnv: true },
      en,
    );
    expect(stdio.ok).toBe(true);
    if (!stdio.ok) return;
    expect(buildMcpServerUpdateRequest(stdio)).toMatchObject({
      env: { MCP_TOKEN: "replacement" },
    });
  });

  it("builds create requests with the transport-specific secret channel", () => {
    const remote = validateMcpServerDraft(
      { ...HTTP_DRAFT, editingId: null, headersText: "Authorization: Bearer x" },
      en,
    );
    expect(remote.ok).toBe(true);
    if (!remote.ok) return;
    expect(buildMcpServerCreateRequest(remote)).toEqual({
      name: "Remote Notes",
      transport: "http",
      url: "https://mcp.example.com/mcp",
      headers: { Authorization: "Bearer x" },
    });

    const stdio = validateMcpServerDraft(
      {
        ...STDIO_DRAFT,
        editingId: null,
        argsText: "server.mjs\n--stdio",
        envText: "MCP_TOKEN=secret",
      },
      en,
    );
    expect(stdio.ok).toBe(true);
    if (!stdio.ok) return;
    expect(buildMcpServerCreateRequest(stdio)).toEqual({
      name: "Local Notes",
      transport: "stdio",
      command: "node",
      args: ["server.mjs", "--stdio"],
      env: { MCP_TOKEN: "secret" },
    });
  });

  it("ignores hidden opposite-transport fields when validating drafts after switching transport", () => {
    const stdioWithBadHeaders = validateMcpServerDraft(
      { ...STDIO_DRAFT, headersText: "not-a-valid-header", envText: "API_KEY=ok" },
      en,
    );
    expect(stdioWithBadHeaders.ok).toBe(true);
    if (stdioWithBadHeaders.ok) {
      expect(stdioWithBadHeaders.hasHeaders).toBe(false);
      expect(stdioWithBadHeaders.headers).toEqual({});
      expect(stdioWithBadHeaders.env).toEqual({ API_KEY: "ok" });
    }

    const httpWithBadEnv = validateMcpServerDraft(
      { ...HTTP_DRAFT, envText: "{}", argsText: "[bad json", headersText: "Authorization: Bearer x" },
      en,
    );
    expect(httpWithBadEnv.ok).toBe(true);
    if (httpWithBadEnv.ok) {
      expect(httpWithBadEnv.hasEnv).toBe(false);
      expect(httpWithBadEnv.env).toEqual({});
      expect(httpWithBadEnv.args).toEqual([]);
      expect(httpWithBadEnv.headers).toEqual({ Authorization: "Bearer x" });
    }
  });
});
