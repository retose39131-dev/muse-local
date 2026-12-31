import type Database from "better-sqlite3";
import { z } from "zod";
import { tokenizeSql } from "../db/sql-guard-helpers.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  MUSE_DB_ALLOWED_TABLES,
  MUSE_DB_DEFAULT_MAX_ROWS,
  MUSE_DB_MAX_BYTES,
  MUSE_DB_MAX_ROWS,
  MUSE_DB_MAX_SQL_LENGTH,
  MUSE_DB_TOOL_NAME,
} from "./muse-db-constants.js";
import {
  validateMuseDbSql,
  verifyMuseDbVdbeAllowlist,
} from "./muse-db-guard.js";
import {
  executeMuseDbQuery,
  type MuseDbQueryResult,
} from "./muse-db-query.js";
import { toolErrorMessage } from "./tool-utils.js";
import { ToolExecutionError, type AgentTool } from "./tools.js";

export {
  MUSE_DB_ALLOWED_TABLES,
  MUSE_DB_DEFAULT_MAX_ROWS,
  MUSE_DB_MAX_BYTES,
  MUSE_DB_MAX_ROWS,
  MUSE_DB_MAX_SQL_LENGTH,
  MUSE_DB_TOOL_NAME,
} from "./muse-db-constants.js";
export {
  validateMuseDbSql,
  verifyMuseDbVdbeAllowlist,
} from "./muse-db-guard.js";
export { executeMuseDbQuery } from "./muse-db-query.js";
export type { MuseDbQueryResult } from "./muse-db-query.js";

export type MuseDbToolInput = Database.Database | { sqlite: Database.Database };

function isSqliteDatabase(input: MuseDbToolInput): input is Database.Database {
  return (
    typeof input === "object" &&
    input !== null &&
    "prepare" in input &&
    typeof input.prepare === "function"
  );
}

/**
 * Classifies whether a `muse_db` SQL query touches sensitive tables that must
 * taint its Run's Sentinel egress decisions.
 */
export function classifyMuseDbTaintSource(
  sql: string,
): "protected_system_file" | "private_memory" | null {
  if (typeof sql !== "string" || sql.trim().length === 0) return null;
  let touchesSystemFiles = false;
  let touchesMemories = false;
  try {
    for (const tok of tokenizeSql(sql)) {
      if (tok.kind !== "word" && tok.kind !== "ident") continue;
      const lower = tok.value.toLowerCase();
      if (lower === "system_files") touchesSystemFiles = true;
      else if (lower === "memories") touchesMemories = true;
    }
  } catch {
    const lower = sql.toLowerCase();
    if (/\bsystem_files\b/.test(lower)) touchesSystemFiles = true;
    if (/\bmemories\b/.test(lower)) touchesMemories = true;
  }
  if (touchesSystemFiles) return "protected_system_file";
  if (touchesMemories) return "private_memory";
  return null;
}

const museDbParamsSchema = z.object({
  sql: z
    .string()
    .trim()
    .min(1, "SQL query is required")
    .max(MUSE_DB_MAX_SQL_LENGTH, "SQL query is too long"),
  maxRows: z.number().int().min(1).max(MUSE_DB_MAX_ROWS).optional(),
});

export function createMuseDbTool(input: MuseDbToolInput): AgentTool {
  const sqlite = isSqliteDatabase(input) ? input : input.sqlite;
  return {
    name: MUSE_DB_TOOL_NAME,
    description:
      "Execute a bounded read-only diagnostic SQLite SELECT/WITH query against allowlisted Muse tables (threads, messages, runs, run_steps, run_subagents, background_subagents, routines, event_hooks, event_hook_events, memories, goals, goal_subgoals, goal_progress_entries, feed_posts, ideas, artifacts, space_definitions, spaces_actions, chat_widgets, system_files, notification_logs, api_access_requests, forget_plans, self_improvement_runs, usage_records, thread_todos, message_reactions, attachments, run_steering). Secrets, credentials, auth, and Sentinel tables are strictly blocked. Results are capped at maxRows (default 50, max 100) and 32 KB JSON.",
    paramsSchema: museDbParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "agent",
        method: MUSE_DB_TOOL_NAME,
        access: "read",
        params,
      };
    },
    describeStep() {
      return "查询诊断数据库";
    },
    async execute(params) {
      const parsed = museDbParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid SQL query arguments"}`,
        );
      }
      try {
        return executeMuseDbQuery(sqlite, parsed.data.sql, {
          ...(parsed.data.maxRows !== undefined ? { maxRows: parsed.data.maxRows } : {}),
        });
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };
}
