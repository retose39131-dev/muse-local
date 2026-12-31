export const MUSE_DB_TOOL_NAME = "muse_db";
export const MUSE_DB_MAX_SQL_LENGTH = 4_000;
export const MUSE_DB_DEFAULT_MAX_ROWS = 50;
export const MUSE_DB_MAX_ROWS = 100;
export const MUSE_DB_MAX_BYTES = 32_768;

export const MUSE_DB_ALLOWED_TABLES: ReadonlySet<string> = new Set([
  "threads", "messages", "runs", "run_steps", "run_subagents", "background_subagents",
  "routines", "event_hooks", "event_hook_events", "memories", "goals", "goal_subgoals", "goal_progress_entries",
  "feed_posts", "ideas", "artifacts", "space_definitions", "spaces_actions",
  "chat_widgets", "system_files", "notification_logs", "api_access_requests", "forget_plans", "self_improvement_runs",
  "usage_records", "thread_todos", "message_reactions", "attachments", "run_steering",
]);
