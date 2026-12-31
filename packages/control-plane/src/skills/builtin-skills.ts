export interface BuiltinSkillDefinition {
  id: string;
  name: string;
  description: string;
  tags: readonly string[];
  content: string;
}

export const BUILTIN_SKILLS: readonly BuiltinSkillDefinition[] = [
  {
    id: "wide-research",
    name: "Wide Research (Parallel Sub-agent Loop)",
    description:
      "Coordinate manager-worker parallel research with spawn_subagent, input deduplication, and explicit coverage reporting.",
    tags: ["research", "subagent", "parallel", "synthesis", "coverage"],
    content: `# Wide Research

Use this workflow when comparing many sources, entities, or URLs that benefit from parallel investigation.

## 1. Scope & Deduplicate Inputs
- Normalize and deduplicate every target (canonical URLs, entity names, or distinct sub-questions) before spawning workers.
- Cap fan-out to focused batches (typically 3–8 workers) so each Sub-agent finishes within its step budget.
- Remember nesting depth is 1: Sub-agents cannot call \`spawn_subagent\`.

## 2. Delegate Disjoint Slices via \`spawn_subagent\`
- Give each worker a concise \`label\` and an unambiguous \`task\` covering one disjoint slice.
- Require every worker to return:
  - Verified findings with source URLs/dates
  - Explicit status: \`ok\`, \`partial\`, or \`failed\` (with exact error or blocker)
  - No speculation when a page is paywalled, rate-limited, or unreachable

## 3. Aggregate & Report Coverage
- Deduplicate overlapping facts across worker summaries and resolve contradictions by citing primary sources.
- Always include an explicit coverage header: \`Coverage: <success_count>/<total> targets verified\`.
- List any failed or partial targets separately so the Owner sees gaps clearly.
- For long reports, publish a clean Markdown Deliverable with \`create_document\`.`,
  },
  {
    id: "skill-creator",
    name: "Skill Creator (Custom Workspace Skills)",
    description:
      "Author and organize reusable custom skills in Sandbox custom-skills/<slug>/SKILL.md with YAML frontmatter.",
    tags: ["skills", "custom-skills", "frontmatter", "workflow", "authoring"],
    content: `# Skill Creator

Store reusable Owner workflows as Markdown files in the Sandbox workspace so Muse discovers them automatically via \`skill_search\` and \`read_skill\`.

## File Layout & Limits
- Path: \`custom-skills/<slug>/SKILL.md\` (use lowercase kebab-case \`<slug>\`, e.g. \`custom-skills/weekly-digest/SKILL.md\`).
- Size budget: keep each \`SKILL.md\` concise and under **64 KB** (Control Plane loads up to **20** custom skills).
- Built-in skills cannot be overridden; if a custom skill uses the same \`<slug>\` as a built-in skill, it is exposed separately as \`custom:<slug>\`.

## YAML Frontmatter
Begin every \`SKILL.md\` with clean frontmatter:
\`\`\`yaml
---
name: Human-Readable Skill Title
description: One-sentence summary of when and why to use this skill
tags: [domain, tool-name, workflow]
learned: true
---
\`\`\`
- \`name\`: clear title shown in search results.
- \`description\`: keyword-rich summary used by \`skill_search\` ranking.
- \`tags\`: inline \`[a, b]\` or YAML \`- item\` list.
- \`learned\`: set \`true\` when distilled from Owner feedback or debugging lessons.

## Body Structure & Verification
1. **When to Use**: exact triggers and non-goals.
2. **Steps**: numbered actions referencing concrete Muse tools and file paths.
3. **Pitfalls & Checks**: failure modes, Sentinel approval expectations, and verification commands.
4. Immediately confirm discovery with \`skill_search({ query: "<slug>" })\` and \`read_skill({ skillId: "<slug>" })\`.`,
  },
  {
    id: "event-hook-scripting",
    name: "Event Hook Scripting & Signed APIs",
    description:
      "Build multi-step or anti-bot scripted Event Hooks under hooks/scripts/ using MUSE_HOOK_STATE_FILE, event_hook_dry_run, and terminal JSON protocol.",
    tags: ["event-hooks", "hooks", "scripting", "wbi", "anti-bot", "dry-run"],
    content: `# Event Hook Scripting

Use \`kind: "script"\` Event Hooks when an endpoint requires multi-step token exchange, anti-bot request signing (such as Bilibili **WBI**), or custom diffing beyond plain HTTP extraction.

## Script Placement & Runtime
- Place scripts under \`hooks/scripts/<name>.mjs\` (or \`.js\`, \`.py\`, \`.sh\`) and set \`scriptPath\` + \`scriptCommand\` (\`node\` | \`python3\` | \`bash\`).
- Scripts run in Sandbox with a **30 s** timeout; outbound HTTP/HTTPS routes through the Sentinel proxy using a per-hook proxy token.
- Injected environment variables:
  - \`MUSE_HOOK_ID\`, \`MUSE_HOOK_NAME\`, \`MUSE_HOOK_URL\` (optional)
  - \`MUSE_HOOK_STATE_FILE\`: JSON file path for persisted cursors/tokens (\`hooks/state/<hookId>.json\` live, isolated temp copy on dry run)
  - \`MUSE_HOOK_DRY_RUN\`: \`"1"\` during \`event_hook_dry_run\`, \`"0"\` on live checks

## Terminal Stdout JSON Protocol
Print diagnostic logs to \`stderr\`. Print **one final JSON object** on the last non-empty line of \`stdout\`:
\`\`\`json
{"decision":"wake","summary":"2 new videos","items":[{"id":"BV1xx","title":"Title","url":"https://..."}],"state":{"seen":["BV1xx"],"wbi":{...}}}
\`\`\`
- \`decision\`: \`"silent"\` (no alert/Run) or \`"wake"\` (trigger configured \`actionMode\`).
- \`state\`: optional JSON object (<= 256 KB) persisted automatically on live runs and returned as \`statePreview\` on dry runs.
- \`retryAfterSeconds\`: optional backoff hint (e.g. after HTTP 412/429 rate limits).

## Multi-Step Anti-Bot Signing (e.g. WBI)
1. Read cached \`img_key\` / \`sub_key\` + expiry from \`MUSE_HOOK_STATE_FILE\`; refresh from the nav endpoint only when missing or expired (> 12 h).
2. Derive the 32-char \`mixin_key\` from \`img_key + sub_key\` via the WBI permutation table.
3. Strip \`!'()*\` from param values, add \`wts = Math.floor(Date.now()/1000)\`, sort keys ASCII-ascending, URL-encode, compute \`w_rid = md5(query + mixin_key)\`, and send with realistic \`User-Agent\` + \`Referer\`.
4. Seed baseline on first run (\`decision: "silent"\` with initial \`seen\` IDs in \`state\`) so historical items never spam the Owner.

## Safe Testing
- Always run \`event_hook_dry_run({ hookId })\` before enabling live schedules: \`MUSE_HOOK_DRY_RUN=1\` runs against a temp state copy and never mutates live state or triggers Runs.
- Set \`disableAfterRun: true\` for one-shot condition watchers.`,
  },
  {
    id: "muse-db-guide",
    name: "Muse DB Read-Only Diagnostics Guide",
    description:
      "Allowlisted SQLite tables, key columns, and query constraints for read-only diagnostics via muse_db.",
    tags: ["muse_db", "sqlite", "diagnostics", "sql", "schema"],
    content: `# Muse DB Diagnostics Guide

Use \`muse_db\` for fast read-only inspection of Control Plane state when debugging Runs, Routines, Event Hooks, or usage.

## Security & Output Limits
- Single \`SELECT\` or \`WITH\` statement only (<= 4,000 chars); \`PRAGMA\`, DDL/DML, \`sqlite_master\`, and multi-statement queries are rejected.
- Output is capped at \`maxRows\` (default 50, max 100) and 32 KB UTF-8 JSON; select unique column aliases (no duplicate column names).
- All timestamps (\`*_at\`) are Unix epoch **milliseconds**; \`memories.embedding\` is redacted to \`[redacted-vector]\`.
- Secret/auth/Sentinel tables (\`vault_secrets\`, \`website_credentials\`, \`owners\`, \`sessions\`, \`passkeys\`, \`sentinel_*\`, \`connector_*\`, \`provider_settings\`, \`custom_providers\`, \`push_subscriptions\`, \`notification_webhooks\`) are strictly blocked.

## Allowlisted Tables & Key Columns
- \`threads\`: \`id, kind, title, pinned, archived, last_read_at, created_at, updated_at\`
- \`messages\`: \`id, thread_id, role, content, status, run_id, tool_call_id, tool_name, input_tokens, output_tokens, created_at, updated_at\`
- \`runs\`: \`id, thread_id, status, title, summary, routine_id, event_hook_id, run_kind, error, input_tokens, output_tokens, created_at, started_at, completed_at\`
- \`run_steps\`: \`id, run_id, step_index, kind, status, provider, model, tool_name, input_tokens, output_tokens, detail, error, subagent_index, started_at, completed_at\`
- \`run_subagents\`: \`id, run_id, subagent_index, label, task, status, summary, input_tokens, output_tokens, started_at, completed_at\`
- \`routines\`: \`id, name, schedule_type, cron_expression, run_at, timezone, thread_id, enabled, consecutive_failures, failure_threshold, paused_reason, last_run_id, last_status, last_error, next_run_at, completed_at\`
- \`event_hooks\`: \`id, name, kind, url, script_path, script_command, cron_expression, extract_mode, action_mode, thread_id, baseline_status, enabled, disable_after_run, consecutive_failures, backoff_until, trigger_count, last_checked_at, last_status, last_error, next_check_at\`
- \`event_hook_events\`: \`id, hook_id, kind, new_item_count, items, run_id, summary, created_at\`
- \`memories\`: \`id, content, category, pinned, source_thread_id, source_run_id, created_at, updated_at\`
- \`goals\`: \`id, title, description, kind, category, status, check_in_cron, routine_id, progress, last_check_in_at, created_at, updated_at\`
- \`feed_posts\`: \`id, title, content, summary, url, source, category, tags, thread_id, run_id, liked, created_at\`
- \`ideas\`: \`id, category, title, description, prompt, status, source, created_at, updated_at\`
- \`artifacts\`: \`id, title, file_name, source_path, kind, mime_type, size, thread_id, run_id, created_at\`
- \`system_files\`: \`path, content, created_at, updated_at\`
- \`notification_logs\`: \`id, channel, event, target, status, status_code, error, deep_link, thread_id, run_id, approval_id, created_at\`
- \`usage_records\`: \`id, provider, model, role, thread_id, run_id, routine_id, input_tokens, output_tokens, cost_micros, created_at\`
- \`thread_todos\`: \`thread_id, items, updated_at\`
- \`message_reactions\`: \`message_id, emoji, created_at\`
- \`attachments\`: \`id, thread_id, message_id, name, workspace_path, mime_type, size, created_at\`
- \`run_steering\`: \`id, run_id, message_id, content, status, created_at, consumed_at\``,
  },
  {
    id: "artifacts-and-spaces",
    name: "Artifacts, Documents & Interactive Spaces",
    description:
      "Best practices for building standalone HTML Spaces (create_space, window.museSpace) and Markdown Documents (create_document, update_artifact).",
    tags: ["artifacts", "spaces", "documents", "html", "museSpace"],
    content: `# Artifacts, Documents & Interactive Spaces

Deliver durable outputs into the Owner's Library instead of dumping long walls of HTML or Markdown into chat messages.

## Choose the Right Tool
- **Interactive Space (\`create_space\`)**: standalone \`text/html\` mini-apps (trackers, calculators, checklists, Kanban boards, visualizations) shown in Library -> Spaces.
- **Document (\`create_document\`)**: structured Markdown reports, specs, or summaries shown in Library -> Documents.
- **Publish File (\`publish_artifact\`)**: binary or script-generated workspace files (CSV, PDF, PNG).
- **In-Place Edit (\`update_artifact\`)**: revise an existing Document or Space without losing its ID or saved Space state.

## Building Clean Interactive Spaces
- Keep HTML self-contained: inline CSS and vanilla JS with zero unapproved external CDN scripts or fonts.
- Use clean semantic HTML, responsive CSS grid/flexbox, accessible color contrast, and clear empty/action states.
- Give every interactive \`<input>\`, \`<textarea>\`, and \`<select>\` a stable \`id\` or \`name\` so Muse auto-persists form state across sessions.
- For structured app state (lists, filters, tabs, notes), use the injected bridge:
  - \`const state = await window.museSpace.getState();\`
  - \`await window.museSpace.setState(nextState);\`
  - \`await window.museSpace.patchState({ filter: "active" });\`
- Guard for standalone preview if needed (\`window.museSpace?.getState\`).

## Updating Safely
- Always call \`read_artifact({ artifactId })\` before \`update_artifact\` so you preserve existing form \`id\`/\`name\` attributes and \`window.museSpace\` state keys.`,
  },
];
