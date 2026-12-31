import type { SpaceActionSourceDto } from "@muse/shared";
import { describe, expect, it } from "vitest";
import {
  MUSE_DB_ALLOWED_TABLES,
  MUSE_DB_MAX_BYTES,
  executeMuseDbQuery,
  validateMuseDbSql,
  verifyMuseDbVdbeAllowlist,
} from "../src/agent/muse-db-tool.js";
import {
  ALLOWED_SPACE_TOOL_NAMES,
  DEFAULT_SPACE_ACTION_TIMEOUT_MS,
  MAX_CONCURRENT_ACTIONS_GLOBAL,
  MAX_CONCURRENT_ACTIONS_PER_SPACE,
  MAX_SPACE_ACTION_EMITTED_EVENTS,
  MAX_SPACE_ACTION_INFERENCE_CALLS,
  SpaceActionExecutionError,
  runSpaceAction,
} from "../src/artifacts/space-action-runner.js";
import { validateCreateSpaceInput } from "../src/artifacts/space-runtime-create.js";
import {
  formatActionError,
  mergeEmittedEvents,
  parseStoredActions,
  safeSerializeResult,
  toDefinitionDto,
  toInvocationDto,
} from "../src/artifacts/space-runtime-dto.js";
import { SpaceDbManager, validateSpaceSql } from "../src/artifacts/space-db.js";
import { SpaceStateStore } from "../src/artifacts/space-state-store.js";
import { openDatabase } from "../src/db/client.js";
import { tokenizeSql } from "../src/db/sql-guard-helpers.js";
import { AppError } from "../src/errors.js";
import { createTempDir } from "./helpers.js";

describe("Ticket 01 v27 shared SQL tokenizer", () => {
  it("tokenizes words, numbers, punctuation, comments, quoted identifiers, and strings", () => {
    const tokens = tokenizeSql(`
      -- leading comment with 'quote' and ;
      /* block comment */
      SELECT "quoted ""ident""", [bracket ident], \`tick ident\`, 'it''s ; -- not comment', X'CAFE', 42
      FROM main.runs;
    `);

    expect(tokens).toEqual([
      { kind: "word", value: "SELECT", upper: "SELECT" },
      { kind: "ident", value: 'quoted "ident"' },
      { kind: "punct", value: "," },
      { kind: "ident", value: "bracket ident" },
      { kind: "punct", value: "," },
      { kind: "ident", value: "tick ident" },
      { kind: "punct", value: "," },
      { kind: "string", value: "it's ; -- not comment" },
      { kind: "punct", value: "," },
      { kind: "string", value: "CAFE" },
      { kind: "punct", value: "," },
      { kind: "number", value: "42" },
      { kind: "word", value: "FROM", upper: "FROM" },
      { kind: "word", value: "main", upper: "MAIN" },
      { kind: "punct", value: "." },
      { kind: "word", value: "runs", upper: "RUNS" },
      { kind: "punct", value: ";" },
    ]);
  });

  it("reports unterminated comments, strings, quoted identifiers, blob literals, and brackets through the configured error seam", () => {
    const failures: Array<[string, string]> = [
      ["SELECT 1 /* open", "Unterminated block comment"],
      ["SELECT 'open", "Unterminated string literal"],
      ['SELECT "open', "Unterminated quoted identifier"],
      ["SELECT `open", "Unterminated quoted identifier"],
      ["SELECT X'CAFE", "Unterminated blob literal"],
      ["SELECT [open", "Unterminated bracketed identifier"],
    ];

    for (const [sql, message] of failures) {
      expect(() => tokenizeSql(sql), sql).toThrow(
        `INVALID_SQL: ${message}`,
      );
    }
  });
});


describe("Ticket 01 v27 space-db safety and query seams", () => {
  it("validates SQL comments, quoted identifiers, strings, and rejects multi-statements outside exec", async () => {
    expect(
      validateSpaceSql(
        `-- keep comments out of guard
         /* block */ SELECT "quoted", [bracket], 'PRAGMA inside string' FROM notes;`,
        { allowMultiStatement: false },
      ),
    ).toContain("SELECT");

    expect(() =>
      validateSpaceSql("SELECT 1; SELECT 2", { allowMultiStatement: false }),
    ).toThrow(/multi-statement/i);
    expect(() =>
      validateSpaceSql("ATTACH DATABASE ':memory:' AS extra", {
        allowMultiStatement: true,
      }),
    ).toThrow(/SPACE_SQL_FORBIDDEN|not permitted/i);
    expect(() =>
      validateSpaceSql(
        "WITH c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT * FROM c",
        { allowMultiStatement: true },
      ),
    ).toThrow(/Recursive CTE|not permitted/i);
    expect(() =>
      validateSpaceSql(
        "INSERT INTO sqlite_master VALUES ('table', 'x', 'x', 0, '')",
        { allowMultiStatement: true },
      ),
    ).toThrow(/sqlite_master|not permitted/i);

    const temp = await createTempDir("ticket01-v27-space-db");
    const manager = new SpaceDbManager(temp.dir, { maxRows: 2 });
    try {
      const id = "space_v27_guard";
      manager.initSchema(
        id,
        "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);",
      );
      manager.run(id, "INSERT INTO notes (body) VALUES (?)", ["alpha"]);
      manager.run(id, "INSERT INTO notes (body) VALUES (?)", ["beta"]);
      manager.run(id, "INSERT INTO notes (body) VALUES (?)", ["gamma"]);

      expect(
        manager.query(
          id,
          "/* leading */ SELECT id, body FROM notes ORDER BY id ASC -- trailing",
        ),
      ).toEqual([
        { id: 1, body: "alpha" },
        { id: 2, body: "beta" },
      ]);
      expect(
        manager.get(id, "SELECT body FROM notes WHERE id = ?", [2]),
      ).toEqual({ body: "beta" });
      expect(() =>
        manager.query(id, "SELECT 1; SELECT 2"),
      ).toThrow(/multi-statement/i);
      expect(() =>
        manager.exec(id, "DELETE FROM notes; ATTACH DATABASE ':memory:' AS x;"),
      ).toThrow(/SPACE_SQL_FORBIDDEN|not permitted/i);
      manager.exec(
        id,
        "INSERT INTO notes (body) VALUES ('delta'); INSERT INTO notes (body) VALUES ('epsilon');",
      );
      expect(manager.query(id, "SELECT count(*) AS total FROM notes")).toEqual([
        { total: 5 },
      ]);
    } finally {
      manager.closeAll();
      await temp.cleanup();
    }
  });
});

describe("Ticket 01 v27 muse_db allowlist and VDBE read-only enforcement", () => {
  it("keeps the static allowlist, rejects writes/multi-statements, and enforces VDBE read-only rootpages", () => {
    expect(MUSE_DB_ALLOWED_TABLES.has("threads")).toBe(true);
    expect(MUSE_DB_ALLOWED_TABLES.has("notification_logs")).toBe(true);
    expect(MUSE_DB_ALLOWED_TABLES.has("owners")).toBe(false);
    expect(MUSE_DB_ALLOWED_TABLES.has("vault_secrets")).toBe(false);
    expect(MUSE_DB_MAX_BYTES).toBe(32_768);

    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      expect(validateMuseDbSql("SELECT id FROM threads;", handle.sqlite)).toBe(
        "SELECT id FROM threads",
      );
      expect(() =>
        validateMuseDbSql("SELECT id FROM threads; SELECT id FROM runs", handle.sqlite),
      ).toThrow(/MULTI_STATEMENT_NOT_ALLOWED/);
      expect(() =>
        validateMuseDbSql("DELETE FROM threads", handle.sqlite),
      ).toThrow(/READ_ONLY_SELECT_REQUIRED|FORBIDDEN_KEYWORD/);
      expect(() =>
        validateMuseDbSql("SELECT * FROM owners", handle.sqlite),
      ).toThrow(/FORBIDDEN_TABLE/);

      const accessed = verifyMuseDbVdbeAllowlist(
        handle.sqlite,
        "SELECT id FROM notification_logs",
      );
      expect([...accessed]).toEqual(["notification_logs"]);
      expect(() =>
        verifyMuseDbVdbeAllowlist(handle.sqlite, "SELECT id FROM owners"),
      ).toThrow(/FORBIDDEN_TABLE/);
      expect(() =>
        verifyMuseDbVdbeAllowlist(
          handle.sqlite,
          "SELECT * FROM pragma_table_info('notification_logs')",
        ),
      ).toThrow(/FORBIDDEN_TABLE|SQL_NOT_READONLY/);

      expect(
        executeMuseDbQuery(handle.sqlite, "SELECT id FROM notification_logs;"),
      ).toEqual({
        columns: ["id"],
        rows: [],
        rowCount: 0,
        truncated: false,
      });
      expect(() =>
        executeMuseDbQuery(handle.sqlite, "UPDATE threads SET title = 'x'"),
      ).toThrow();
      expect(handle.sqlite.pragma("query_only", { simple: true })).toBe(0);
    } finally {
      handle.close();
    }
  });
});


describe("Ticket 01 v27 space-action-runner constants and RPC guardrails", () => {
  it("exports bounded constants and enforces ctx.tool allowlist and invalid state RPC guardrails", async () => {
    expect(DEFAULT_SPACE_ACTION_TIMEOUT_MS).toBe(5_000);
    expect(MAX_SPACE_ACTION_EMITTED_EVENTS).toBe(16);
    expect(MAX_SPACE_ACTION_INFERENCE_CALLS).toBe(2);
    expect(MAX_CONCURRENT_ACTIONS_PER_SPACE).toBe(2);
    expect(MAX_CONCURRENT_ACTIONS_GLOBAL).toBe(8);
    expect(ALLOWED_SPACE_TOOL_NAMES.has("web_search")).toBe(true);
    expect(ALLOWED_SPACE_TOOL_NAMES.has("sandbox_run_command")).toBe(false);

    const temp = await createTempDir("ticket01-v27-space-action");
    const dbManager = new SpaceDbManager(temp.dir);
    const stateStore = new SpaceStateStore(temp.dir);
    try {
      const artifact = {
        id: "space_action_v27",
        title: "Action Guard",
        fileName: "action.html",
        mimeType: "text/html",
      };
      await expect(
        runSpaceAction({
          artifact,
          code: `return await ctx.tool("sandbox_run_command", { command: "id" });`,
          input: {},
          spaceDb: dbManager,
          spaceStates: stateStore,
        }),
      ).rejects.toThrow(/SPACE_TOOL_DENIED/);
      await expect(
        runSpaceAction({
          artifact,
          code: `await ctx.state.set("not-an-object"); return { ok: true };`,
          input: {},
          spaceDb: dbManager,
          spaceStates: stateStore,
        }),
      ).rejects.toThrow(/INVALID_SPACE_STATE/);

      const error = new SpaceActionExecutionError("SAMPLE", "SAMPLE: failed");
      expect(error.name).toBe("SpaceActionExecutionError");
      expect(error.code).toBe("SAMPLE");
    } finally {
      dbManager.closeAll();
      await temp.cleanup();
    }
  });
});


describe("Ticket 01 v27 space-runtime DTO and validation seams", () => {
  const validAction: SpaceActionSourceDto = {
    name: "report_completion",
    description: "Record a completion",
    code: "return { ok: true };",
  };

  it("parses stored actions, builds definition/invocation DTOs, merges events, and caps serialized results", () => {
    expect(parseStoredActions("not json")).toEqual([]);
    expect(
      parseStoredActions(
        JSON.stringify([validAction, { name: "bad" }, null]),
      ),
    ).toEqual([validAction]);

    const definition = toDefinitionDto(
      {
        artifactId: "art-1",
        runtimeKind: "fullstack",
        actionsJson: JSON.stringify([validAction]),
        schemaSql: null,
        createdAt: 1,
        updatedAt: 2,
      },
      true,
    );
    expect(definition).toEqual({
      artifactId: "art-1",
      runtimeKind: "fullstack",
      hasDb: true,
      actions: [
        {
          name: "report_completion",
          description: "Record a completion",
        },
      ],
      updatedAt: "1970-01-01T00:00:00.002Z",
    });

    const invocation = toInvocationDto({
      id: "inv-1",
      artifactId: "art-1",
      action: "report_completion",
      caller: "unknown-caller",
      runId: null,
      threadId: "main",
      inputJson: JSON.stringify({ label: "Desk" }),
      resultJson: JSON.stringify({ ok: true }),
      status: "error",
      error: "boom",
      durationMs: 12,
      createdAt: 1_000,
    });
    expect(invocation).toEqual({
      id: "inv-1",
      artifactId: "art-1",
      action: "report_completion",
      caller: "agent",
      runId: null,
      threadId: "main",
      input: { label: "Desk" },
      result: { ok: true },
      status: "error",
      error: "boom",
      durationMs: 12,
      createdAt: "1970-01-01T00:00:01.000Z",
    });

    const base = { answer: 42 };
    expect(mergeEmittedEvents(base, [])).toBe(base);
    expect(
      mergeEmittedEvents(base, [{ event: "done", payload: { at: 1 } }]),
    ).toEqual({
      answer: 42,
      events: [{ event: "done", payload: { at: 1 } }],
    });
    expect(mergeEmittedEvents("plain", [{ event: "x", payload: null }])).toEqual({
      value: "plain",
      events: [{ event: "x", payload: null }],
    });
    expect(mergeEmittedEvents(null, [{ event: "x", payload: 1 }])).toEqual({
      events: [{ event: "x", payload: 1 }],
    });

    expect(JSON.parse(safeSerializeResult({ ok: true }))).toEqual({ ok: true });
    const truncated = safeSerializeResult({ blob: "Z".repeat(70_000) });
    expect(truncated).toContain('"truncated":true');
    expect(truncated).toContain('"preview"');

    expect(formatActionError(new AppError(400, "BAD_INPUT", "invalid"))).toBe(
      "BAD_INPUT: invalid",
    );
    expect(
      formatActionError(new SpaceActionExecutionError("X", "X: failed")),
    ).toBe("X: failed");
  });

  it("validates create-space input bounds, duplicate action names, and guarded schema SQL", () => {
    const validated = validateCreateSpaceInput({
      title: "  Focus Room  ",
      html: "<!doctype html><html><body>ok</body></html>",
      actions: [validAction],
      schemaSql: "CREATE TABLE notes (id INTEGER PRIMARY KEY);",
      initialState: { step: 0 },
      threadId: "main",
      runId: "run-1",
    });
    expect(validated.title).toBe("Focus Room");
    expect(validated.actions).toEqual([validAction]);
    expect(validated.schemaSql).toBe("CREATE TABLE notes (id INTEGER PRIMARY KEY);");
    expect(validated.initialState).toEqual({ step: 0 });

    expect(() =>
      validateCreateSpaceInput({
        title: "",
        html: "<html></html>",
        actions: [validAction],
        threadId: "main",
        runId: "run-1",
      }),
    ).toThrow(/title must be between/i);
    expect(() =>
      validateCreateSpaceInput({
        title: "Dup",
        html: "<html></html>",
        actions: [validAction, validAction],
        threadId: "main",
        runId: "run-1",
      }),
    ).toThrow(/Duplicate Space action name/);
    expect(() =>
      validateCreateSpaceInput({
        title: "Unsafe",
        html: "<html></html>",
        actions: [validAction],
        schemaSql: "CREATE TABLE ok (id INT); ATTACH DATABASE ':memory:' AS evil;",
        threadId: "main",
        runId: "run-1",
      }),
    ).toThrow(/SPACE_SQL_FORBIDDEN|not permitted/i);
  });
});
