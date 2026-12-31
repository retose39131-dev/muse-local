import { describe, expect, it } from "vitest";
import {
  SANDBOX_BROWSER_A11Y_STATE_KEYS,
  SANDBOX_BROWSER_REF_PATTERN,
  SANDBOX_RPC_METHODS,
  normalizeBrowserRef,
  sandboxBrowserNavigateRequestSchema,
  sandboxFileWriteRequestSchema,
  sandboxRpcFailureSchema,
  sandboxRpcRequestSchema,
} from "@muse/shared";
import { PasskeyService } from "../src/auth/passkey-service.js";
import type { AgentToolContext } from "../src/agent/tools.js";
import { createCalendarConnectorTools } from "../src/connectors/calendar-tools.js";
import { createGmailConnectorTools } from "../src/connectors/gmail-tools.js";
import {
  GOOGLE_CONNECTOR_TOOL_NAMES,
  aggregateRedactions,
  createGoogleConnectorTools,
} from "../src/connectors/tools.js";
import type { GoogleWorkspaceConnectorService } from "../src/connectors/service.js";
import type { SentinelService } from "../src/sentinel/service.js";
import { SandboxRpcError, type SandboxClientLike } from "../src/sandbox/client.js";
import {
  MAX_TOOL_INPUT_SUMMARY_LENGTH,
  MAX_TOOL_OUTPUT_CHARS,
  SANDBOX_TOOL_DEFINITIONS,
  SANDBOX_TOOL_NAMES,
  SandboxToolRunner,
  createSandboxAction,
  createSandboxAgentTools,
  summarizeToolInput,
} from "../src/sandbox/tools.js";
import {
  readFileArgsSchema,
  runCommandArgsSchema,
  type SandboxToolName,
} from "../src/sandbox/tool-schemas.js";
import { SandboxToolRunner as DirectSandboxToolRunner } from "../src/sandbox/tool-runner.js";
import {
  type HttpTransportOptions,
  LegacySseTransport,
  StreamableHttpTransport,
  buildHeaders,
  matchResponse,
  parseJsonResponseText,
} from "../src/connectors/mcp/http-transport.js";
import { parseSseMessages } from "../src/connectors/mcp/legacy-sse-transport.js";
import { StreamableHttpTransport as DirectStreamableHttpTransport } from "../src/connectors/mcp/streamable-http-transport.js";
import {
  McpTransportError,
  type JsonRpcMessage,
  type ParsedSseEvent,
} from "../src/connectors/mcp/protocol.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { owners, passkeys } from "../src/db/schema.js";

describe("Ticket 03 v10 shared sandbox module re-exports", () => {
  it("keeps RPC method constants and request schemas available through @muse/shared", () => {
    expect(SANDBOX_RPC_METHODS).toContain("fs.read");
    expect(SANDBOX_RPC_METHODS).toContain("browser.takeover.lock");
    expect(SANDBOX_RPC_METHODS).toContain("workspace.reset");

    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "fs.read",
        path: "notes/plan.md",
      }).success,
    ).toBe(true);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "https://example.com",
      }).success,
    ).toBe(true);
    expect(
      sandboxBrowserNavigateRequestSchema.safeParse({
        method: "browser.navigate",
        runId: "run-1",
        url: "file:///etc/passwd",
      }).success,
    ).toBe(false);
    expect(
      sandboxRpcRequestSchema.safeParse({ method: "fs.unknown", path: "x" })
        .success,
    ).toBe(false);
    expect(
      sandboxFileWriteRequestSchema.safeParse({
        path: "notes.md",
        content: "hello",
      }).success,
    ).toBe(true);
    expect(sandboxRpcFailureSchema).toHaveProperty("safeParse");
  });

  it("keeps browser ref helpers and A11y state constants available through @muse/shared", () => {
    expect(SANDBOX_BROWSER_REF_PATTERN.test("e12")).toBe(true);
    expect(SANDBOX_BROWSER_REF_PATTERN.test("[ref=E12]")).toBe(true);
    expect(normalizeBrowserRef(" [ref=e12] ")).toBe("e12");
    expect(() => normalizeBrowserRef("selector-12")).toThrow(
      /Invalid browser element ref/,
    );
    expect(SANDBOX_BROWSER_A11Y_STATE_KEYS).toEqual([
      "active",
      "checked",
      "disabled",
      "expanded",
      "invalid",
      "level",
      "pressed",
      "required",
      "selected",
    ]);
  });
});

describe("Ticket 03 v10 Control Plane passkey-service module", () => {
  function createFixture() {
    const handle: DatabaseHandle = openDatabase({ dbPath: ":memory:" });
    let now = 1_767_225_600_000;
    let owner: typeof owners.$inferSelect | undefined;
    const service = new PasskeyService({
      db: handle.db,
      clock: () => new Date(now),
      getOwner: () => owner,
    });
    return {
      handle,
      service,
      advance: (ms: number) => {
        now += ms;
      },
      setOwner: () => {
        owner = {
          id: 1,
          passwordHash: "hash",
          createdAt: now,
          updatedAt: now,
        };
        handle.db.insert(owners).values(owner).run();
      },
    };
  }

  it("enforces setup, passkey availability and challenge expiry through its public interface", async () => {
    const fixture = createFixture();
    try {
      expect(fixture.service.availability()).toEqual({
        available: false,
        count: 0,
      });
      await expect(
        fixture.service.startRegistration("muse.local"),
      ).rejects.toMatchObject({ code: "SETUP_REQUIRED", status: 409 });

      fixture.setOwner();
      expect(fixture.service.availability()).toEqual({
        available: false,
        count: 0,
      });
      await expect(fixture.service.startLogin("muse.local")).rejects.toMatchObject({
        code: "NO_PASSKEYS",
        status: 409,
      });

      const flow = await fixture.service.startRegistration("muse.local");
      expect(flow.flowId.length).toBeGreaterThan(0);
      expect(typeof (flow.options as { challenge?: unknown }).challenge).toBe(
        "string",
      );

      fixture.advance(5 * 60_000 + 1);
      await expect(
        fixture.service.verifyRegistration({
          flowId: flow.flowId,
          response: {
            id: "cred-1",
            rawId: "cred-1",
            type: "public-key",
            clientExtensionResults: {},
            response: {
              clientDataJSON: "e30",
              attestationObject: "o2Zmb3JtZm5vbmU",
            },
          },
          origin: "https://muse.local",
          rpID: "muse.local",
        }),
      ).rejects.toMatchObject({
        code: "PASSKEY_CHALLENGE_INVALID",
        status: 400,
      });
    } finally {
      fixture.handle.close();
    }
  });

  it("lists, renames and deletes persisted passkeys with DTO mapping and not-found errors", () => {
    const fixture = createFixture();
    try {
      fixture.setOwner();
      fixture.handle.db
        .insert(passkeys)
        .values({
          id: "cred-1",
          ownerId: 1,
          name: "Laptop",
          publicKey: "pk",
          counter: 3,
          transports: '["internal", 7, "hybrid"]',
          deviceType: "multiDevice",
          backedUp: true,
          createdAt: 5_000,
          lastUsedAt: 9_000,
        })
        .run();

      expect(fixture.service.availability()).toEqual({
        available: true,
        count: 1,
      });
      expect(fixture.service.list()).toEqual([
        {
          id: "cred-1",
          name: "Laptop",
          transports: ["internal", "hybrid"],
          deviceType: "multiDevice",
          backedUp: true,
          createdAt: new Date(5_000).toISOString(),
          lastUsedAt: new Date(9_000).toISOString(),
        },
      ]);

      const renamed = fixture.service.rename("cred-1", "  Work laptop  ");
      expect(renamed.name).toBe("Work laptop");
      expect(fixture.service.list()[0]?.name).toBe("Work laptop");
      expect(() => fixture.service.rename("missing", "Name")).toThrowError(
        expect.objectContaining({ code: "PASSKEY_NOT_FOUND", status: 404 }),
      );
      expect(() => fixture.service.rename("cred-1", "   ")).toThrowError(
        expect.objectContaining({ code: "VALIDATION_ERROR", status: 400 }),
      );

      fixture.service.delete("cred-1");
      expect(fixture.service.list()).toEqual([]);
      expect(() => fixture.service.delete("cred-1")).toThrowError(
        expect.objectContaining({ code: "PASSKEY_NOT_FOUND", status: 404 }),
      );
    } finally {
      fixture.handle.close();
    }
  });
});

describe("Ticket 03 v10 Control Plane MCP HTTP transport modules", () => {
  it("merges headers and matches JSON-RPC responses through shared HTTP helpers", () => {
    const headers = buildHeaders(
      { "X-Api-Key": "base-key" },
      { "x-api-key": "override-key", "content-type": "application/json" },
    );
    expect(headers.get("x-api-key")).toBe("base-key");
    expect(headers.get("content-type")).toBe("application/json");

    const messages: JsonRpcMessage[] = [
      { jsonrpc: "2.0", method: "notifications/progress" },
      { jsonrpc: "2.0", id: 2, result: { ok: true } },
      { jsonrpc: "2.0", id: 3, result: { ok: false } },
    ];
    expect(matchResponse(messages, 2)).toEqual(messages[1]);
    expect(matchResponse(messages, 9)).toBeNull();

    expect(
      parseJsonResponseText('[{"jsonrpc":"2.0","method":"x"},{"jsonrpc":"2.0","id":1,"result":{"ok":true}}]'),
    ).toEqual({ jsonrpc: "2.0", id: 1, result: { ok: true } });
    expect(() => parseJsonResponseText("   ")).toThrowError(
      expect.objectContaining({ code: "MCP_EMPTY_RESPONSE" }),
    );
    expect(() => parseJsonResponseText("not-json")).toThrowError(
      expect.objectContaining({ code: "MCP_INVALID_JSON" }),
    );
    expect(() => parseJsonResponseText('{"foo":"bar"}')).toThrowError(
      expect.objectContaining({ code: "MCP_INVALID_RESPONSE" }),
    );
  });

  it("parses SSE message events and re-exports both transports from http-transport", () => {
    const single: ParsedSseEvent = {
      event: "message",
      data: '{"jsonrpc":"2.0","id":7,"result":{"tools":[]}}',
    };
    expect(parseSseMessages(single)).toEqual([
      { jsonrpc: "2.0", id: 7, result: { tools: [] } },
    ]);

    const batch: ParsedSseEvent = {
      event: "message",
      data: '[{"jsonrpc":"2.0","method":"notifications/progress"},{"jsonrpc":"2.0","id":8,"result":1}]',
    };
    expect(parseSseMessages(batch)).toEqual([
      { jsonrpc: "2.0", method: "notifications/progress" },
      { jsonrpc: "2.0", id: 8, result: 1 },
    ]);
    expect(parseSseMessages({ event: "message", data: "  " })).toEqual([]);
    expect(parseSseMessages({ event: "message", data: "{broken" })).toEqual([]);

    expect(StreamableHttpTransport).toBe(DirectStreamableHttpTransport);
    expect(LegacySseTransport).toBeTypeOf("function");
    const options: HttpTransportOptions = { url: "https://mcp.example.com" };
    expect(new StreamableHttpTransport(options)).toBeInstanceOf(
      StreamableHttpTransport,
    );
    expect(new McpTransportError("X", "message").code).toBe("X");
  });
});

describe("Ticket 03 v10 Control Plane Google connector tool modules", () => {
  const redactions = {
    otpCodes: 1,
    resetLinks: 0,
    magicLinks: 0,
    total: 1,
    categories: ["one_time_code" as const],
    notice: "One-time code redacted",
  };

  function createFixture() {
    const calls = {
      gmailList: [] as Array<{ query?: string; maxResults: number }>,
      gmailGet: [] as string[],
      calendarList: [] as Array<Record<string, unknown>>,
      calendarCreate: [] as Array<Record<string, unknown>>,
    };
    const connectors = {
      async listGmailMessages(input: { query?: string; maxResults: number }) {
        calls.gmailList.push(input);
        return [
          {
            id: "msg-1",
            threadId: "thread-1",
            subject: "Your code",
            from: "sender@example.com",
            date: null,
            snippet: "Your verification code is [redacted]",
            labelIds: ["INBOX"],
            redactions,
          },
        ];
      },
      async getGmailMessage(messageId: string) {
        calls.gmailGet.push(messageId);
        return {
          id: messageId,
          threadId: "thread-1",
          subject: "Your code",
          from: "sender@example.com",
          to: "owner@example.com",
          cc: null,
          date: null,
          snippet: "Your verification code is [redacted]",
          labelIds: ["INBOX"],
          body: "Your verification code is [redacted]",
          redactions,
        };
      },
      async listCalendarEvents(input: Record<string, unknown>) {
        calls.calendarList.push(input);
        return [
          {
            id: "evt-1",
            summary: "Standup",
            status: "confirmed",
            htmlLink: null,
            description: "Code [redacted]",
            location: null,
            start: null,
            end: null,
            attendees: null,
            redactions,
          },
        ];
      },
      async createCalendarEvent(body: Record<string, unknown>) {
        calls.calendarCreate.push(body);
        return { id: "evt-2", summary: body.summary ?? null };
      },
    };
    return {
      connectors: connectors as unknown as GoogleWorkspaceConnectorService,
      calls,
    };
  }

  function createSentinelSpy() {
    const appended: Array<{
      action: Record<string, unknown>;
      decision: Record<string, unknown>;
      context: Record<string, unknown>;
    }> = [];
    const sentinel = {
      audit: {
        append(
          action: Record<string, unknown>,
          decision: Record<string, unknown>,
          context: Record<string, unknown>,
        ) {
          appended.push({ action, decision, context });
        },
      },
    } as unknown as SentinelService;
    return { sentinel, appended };
  }

  const context: AgentToolContext = {
    runId: "run-1",
    threadId: "thread-1",
    toolCallId: "call-1",
    signal: new AbortController().signal,
  };

  it("builds Gmail tools in the extracted module and audits redactions on reads", async () => {
    const { connectors, calls } = createFixture();
    const { sentinel, appended } = createSentinelSpy();
    const tools = createGmailConnectorTools(connectors, { sentinel });

    expect(tools.map((tool) => tool.name)).toEqual([
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailSearchMessages,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailGetMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailCreateDraft,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailSendEmail,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailArchiveMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailStarMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailDeleteMessage,
    ]);

    const listTool = tools.find(
      (tool) => tool.name === GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
    )!;
    expect(listTool.buildAction({ maxResults: 5 })).toMatchObject({
      kind: "connector",
      target: "gmail",
      method: "list_messages",
      access: "read",
    });
    await listTool.execute({ maxResults: 5 }, context);
    expect(calls.gmailList).toEqual([{ maxResults: 5 }]);

    const getTool = tools.find(
      (tool) => tool.name === GOOGLE_CONNECTOR_TOOL_NAMES.gmailGetMessage,
    )!;
    await getTool.execute({ messageId: "msg-1" }, context);
    expect(calls.gmailGet).toEqual(["msg-1"]);

    expect(appended).toHaveLength(2);
    expect(appended[0]?.action).toMatchObject({
      kind: "connector",
      target: "gmail",
      method: "list_messages",
      access: "read",
    });
    expect(appended[0]?.decision).toMatchObject({
      effect: "allow",
      reasonCode: "email_sensitive_content_redacted",
      reasonParams: { categories: "one_time_code" },
    });
    expect(appended[0]?.context).toMatchObject({
      threadId: "thread-1",
      runId: "run-1",
      toolCallId: "call-1",
      toolName: GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
    });
    expect(appended[1]?.action).toMatchObject({
      method: "get_message",
      access: "read",
    });
  });

  it("builds Calendar tools in the extracted module and audits redactions on list reads", async () => {
    const { connectors, calls } = createFixture();
    const { sentinel, appended } = createSentinelSpy();
    const tools = createCalendarConnectorTools(connectors, { sentinel });

    expect(tools.map((tool) => tool.name)).toEqual([
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarGetFreeBusy,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarCreateEvent,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarUpdateEvent,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarDeleteEvent,
    ]);

    const listTool = tools.find(
      (tool) => tool.name === GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
    )!;
    expect(
      listTool.buildAction({ maxResults: 20, query: "standup" }),
    ).toMatchObject({
      kind: "connector",
      target: "calendar",
      method: "list_events",
      access: "read",
    });
    await listTool.execute({ maxResults: 20, query: "standup" }, context);
    expect(calls.calendarList).toEqual([
      { query: "standup", maxResults: 20 },
    ]);
    expect(appended).toHaveLength(1);
    expect(appended[0]?.action).toMatchObject({
      kind: "connector",
      target: "calendar",
      method: "list_events",
      access: "read",
    });
    expect(appended[0]?.decision).toMatchObject({
      reasonCode: "email_sensitive_content_redacted",
      reasonParams: { categories: "one_time_code" },
    });

    const createTool = tools.find(
      (tool) => tool.name === GOOGLE_CONNECTOR_TOOL_NAMES.calendarCreateEvent,
    )!;
    await createTool.execute(
      {
        summary: "Planning",
        start: "2026-01-01T10:00:00Z",
        end: "2026-01-01T11:00:00Z",
        attendees: ["owner@example.com"],
        timeZone: "UTC",
      },
      context,
    );
    expect(calls.calendarCreate).toEqual([
      {
        summary: "Planning",
        start: { dateTime: "2026-01-01T10:00:00Z", timeZone: "UTC" },
        end: { dateTime: "2026-01-01T11:00:00Z", timeZone: "UTC" },
        attendees: [{ email: "owner@example.com" }],
      },
    ]);
  });

  it("composes Gmail and Calendar tools through tools.ts and re-exports redaction aggregation", () => {
    const { connectors } = createFixture();
    const all = createGoogleConnectorTools(connectors);
    expect(all).toHaveLength(13);
    expect(all.map((tool) => tool.name)).toEqual([
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailSearchMessages,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailGetMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailCreateDraft,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailSendEmail,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailArchiveMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailStarMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.gmailDeleteMessage,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarGetFreeBusy,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarCreateEvent,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarUpdateEvent,
      GOOGLE_CONNECTOR_TOOL_NAMES.calendarDeleteEvent,
    ]);
    expect(aggregateRedactions([redactions, null])).toMatchObject({
      total: 1,
      categories: ["one_time_code"],
    });
  });
});

describe("Ticket 03 v10 Control Plane Sandbox tool modules", () => {
  function createSandboxStub(overrides: Record<string, unknown> = {}) {
    const stub = {
      isConfigured: () => true,
      health: async () => ({ ok: true, latencyMs: 0 }),
      listDirectory: async () => ({
        path: ".",
        entries: [
          { name: "notes", kind: "directory", size: null },
          { name: "a.md", kind: "file", size: 12 },
        ],
      }),
      readFile: async (path: string) => ({
        path,
        content: "hello world",
        size: 11,
        truncated: false,
      }),
      writeFile: async (path: string, content: string) => ({
        path,
        bytesWritten: content.length,
      }),
      deleteFile: async (path: string) => ({ path, deleted: true }),
      moveFile: async (from: string, to: string) => ({
        from,
        to,
        moved: true,
      }),
      glob: async (pattern: string, path: string) => ({
        path,
        pattern,
        matches: ["reports/q1.csv"],
      }),
      runShell: async (command: string) => ({
        command,
        exitCode: 0,
        signal: null,
        stdout: "ok",
        stderr: "",
        timedOut: false,
        truncated: false,
        durationMs: 42,
      }),
      ...overrides,
    };
    return stub as unknown as SandboxClientLike;
  }

  it("validates Sandbox tool schemas and builds typed Sentinel actions", () => {
    expect(SANDBOX_TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      SANDBOX_TOOL_NAMES.listDir,
      SANDBOX_TOOL_NAMES.readFile,
      SANDBOX_TOOL_NAMES.writeFile,
      SANDBOX_TOOL_NAMES.editFile,
      SANDBOX_TOOL_NAMES.deleteFile,
      SANDBOX_TOOL_NAMES.moveFile,
      SANDBOX_TOOL_NAMES.glob,
      SANDBOX_TOOL_NAMES.runCommand,
    ]);
    expect(readFileArgsSchema.safeParse({ path: "notes.md" }).success).toBe(
      true,
    );
    expect(readFileArgsSchema.safeParse({ path: "" }).success).toBe(false);
    expect(
      runCommandArgsSchema.safeParse({ command: "ls", timeoutMs: 1_000 })
        .success,
    ).toBe(true);
    expect(runCommandArgsSchema.safeParse({ command: "" }).success).toBe(
      false,
    );
    expect(
      runCommandArgsSchema.safeParse({ command: "ls", timeoutMs: -1 }).success,
    ).toBe(false);

    const readName: SandboxToolName = SANDBOX_TOOL_NAMES.readFile;
    expect(createSandboxAction(readName, { path: "notes.md" })).toEqual({
      kind: "tool",
      target: "sandbox",
      method: SANDBOX_TOOL_NAMES.readFile,
      path: "notes.md",
      params: { path: "notes.md" },
      access: "read",
    });
    expect(
      createSandboxAction(SANDBOX_TOOL_NAMES.writeFile, {
        path: "notes.md",
      }).access,
    ).toBe("write");
    expect(
      createSandboxAction(SANDBOX_TOOL_NAMES.runCommand, { command: "ls" })
        .path,
    ).toBeNull();
  });

  it("executes Sandbox tools through the extracted runner with formatting and errors", async () => {
    expect(SandboxToolRunner).toBe(DirectSandboxToolRunner);
    const runner = new SandboxToolRunner(createSandboxStub());

    expect(await runner.execute(SANDBOX_TOOL_NAMES.listDir, {})).toEqual({
      ok: true,
      output: [
        "path: .",
        "entries (2):",
        "- notes/",
        "- a.md (file, 12 bytes)",
      ].join("\n"),
      error: null,
    });
    expect(await runner.execute(SANDBOX_TOOL_NAMES.writeFile, {
      path: "a.md",
      content: "hello",
    })).toEqual({ ok: true, output: "Wrote 5 bytes to a.md", error: null });
    expect(await runner.execute(SANDBOX_TOOL_NAMES.moveFile, {
      from: "a.md",
      to: "b.md",
    })).toEqual({ ok: true, output: "Moved a.md to b.md", error: null });
    expect(await runner.execute(SANDBOX_TOOL_NAMES.glob, {
      pattern: "**/*.csv",
    })).toEqual({
      ok: true,
      output: [
        "path: .",
        "pattern: **/*.csv",
        "matches (1):",
        "reports/q1.csv",
      ].join("\n"),
      error: null,
    });
    expect(await runner.execute(SANDBOX_TOOL_NAMES.deleteFile, {
      path: "a.md",
    })).toEqual({ ok: true, output: "Deleted a.md", error: null });

    expect(await runner.execute(SANDBOX_TOOL_NAMES.readFile, { path: "" })).toEqual(
      {
        ok: false,
        output: "",
        error: "INVALID_ARGUMENTS: Path is required",
      },
    );
    expect(await runner.execute("sandbox_unknown", {})).toEqual({
      ok: false,
      output: "",
      error: "UNKNOWN_TOOL: sandbox_unknown",
    });

    const noDelete = new SandboxToolRunner(
      createSandboxStub({ deleteFile: undefined }),
    );
    expect(await noDelete.execute(SANDBOX_TOOL_NAMES.deleteFile, { path: "a" })).toEqual(
      {
        ok: false,
        output: "",
        error: "SANDBOX_UNAVAILABLE: Sandbox does not expose file delete",
      },
    );

    const truncated = new SandboxToolRunner(
      createSandboxStub({
        readFile: async () => ({
          path: "big.txt",
          content: "x".repeat(MAX_TOOL_OUTPUT_CHARS + 100),
          size: MAX_TOOL_OUTPUT_CHARS + 100,
          truncated: false,
        }),
      }),
    );
    const truncatedResult = await truncated.execute(
      SANDBOX_TOOL_NAMES.readFile,
      { path: "big.txt" },
    );
    expect(truncatedResult.ok).toBe(true);
    expect(truncatedResult.output).toHaveLength(
      MAX_TOOL_OUTPUT_CHARS + "\n…[output truncated for storage]".length,
    );
    expect(truncatedResult.output.endsWith("\n…[output truncated for storage]")).toBe(
      true,
    );

    const timedOut = new SandboxToolRunner(
      createSandboxStub({
        runShell: async (command: string) => ({
          command,
          exitCode: null,
          signal: "SIGTERM",
          stdout: "",
          stderr: "timeout",
          timedOut: true,
          truncated: false,
          durationMs: 2500,
        }),
      }),
    );
    const timeoutResult = await timedOut.execute(
      SANDBOX_TOOL_NAMES.runCommand,
      { command: "sleep 99", timeoutMs: 2500 },
    );
    expect(timeoutResult).toEqual({
      ok: false,
      output: [
        "exitCode: null",
        "timedOut: true",
        "truncated: false",
        "durationMs: 2500",
        "signal: SIGTERM",
        "stdout:",
        "",
        "stderr:",
        "timeout",
      ].join("\n"),
      error: "Command timed out (limit 2500)",
    });

    const aborted = new SandboxToolRunner(
      createSandboxStub({
        readFile: async () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          throw error;
        },
      }),
    );
    await expect(
      aborted.execute(SANDBOX_TOOL_NAMES.readFile, { path: "a.md" }),
    ).rejects.toThrow("aborted");

    const rpcFailure = new SandboxToolRunner(
      createSandboxStub({
        readFile: async () => {
          throw new SandboxRpcError("FS_NOT_FOUND", "missing", 404);
        },
      }),
    );
    expect(
      await rpcFailure.execute(SANDBOX_TOOL_NAMES.readFile, { path: "a.md" }),
    ).toEqual({ ok: false, output: "", error: "FS_NOT_FOUND: missing" });
  });

  it("exposes Sandbox agent tools with tool execution errors and summary helpers", async () => {
    const tools = createSandboxAgentTools(createSandboxStub());
    expect(tools.map((tool) => tool.name)).toEqual([
      SANDBOX_TOOL_NAMES.listDir,
      SANDBOX_TOOL_NAMES.readFile,
      SANDBOX_TOOL_NAMES.writeFile,
      SANDBOX_TOOL_NAMES.editFile,
      SANDBOX_TOOL_NAMES.deleteFile,
      SANDBOX_TOOL_NAMES.moveFile,
      SANDBOX_TOOL_NAMES.glob,
      SANDBOX_TOOL_NAMES.runCommand,
      "muse_edit",
    ]);
    const readTool = tools.find(
      (tool) => tool.name === SANDBOX_TOOL_NAMES.readFile,
    )!;
    expect(readTool.buildAction({ path: "a.md" })).toMatchObject({
      kind: "tool",
      target: "sandbox",
      method: SANDBOX_TOOL_NAMES.readFile,
      access: "read",
    });
    const context = {
      runId: "run-1",
      threadId: "thread-1",
      toolCallId: "call-1",
      signal: new AbortController().signal,
    };
    await expect(readTool.execute({ path: "a.md" }, context)).resolves.toBe(
      "hello world",
    );
    await expect(readTool.execute({ path: "" }, context)).rejects.toThrow(
      /INVALID_ARGUMENTS: Path is required/,
    );

    expect(maxSummary()).toBe(MAX_TOOL_INPUT_SUMMARY_LENGTH + 1);
  });

  function maxSummary(): number {
    const input = { value: "x".repeat(MAX_TOOL_INPUT_SUMMARY_LENGTH + 100) };
    const summary = summarizeToolInput(input);
    expect(summary.endsWith("…")).toBe(true);
    expect(summary).toHaveLength(MAX_TOOL_INPUT_SUMMARY_LENGTH + 1);
    return summary.length;
  }
});
