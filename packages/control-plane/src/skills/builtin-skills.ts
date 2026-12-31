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
      "Coordinate parallel research with subagent_spawn, spawn_subagent, browser_deep_research, deduplication, and coverage.",
    tags: ["research", "subagent", "parallel", "synthesis", "coverage", "deep-research"],
    content: `# Wide Research

Use this workflow when comparing many sources, entities, or URLs that benefit from parallel investigation.

## 1. Choose Sync vs Non-Blocking Execution
- **Non-blocking background research (M3)**: call \`subagent_spawn\` (default \`background: true\`) for multi-minute investigations or parallel workstreams so you reply to the Owner immediately and synthesize findings upon handoff; inspect or cancel via \`subagent_list\`, \`subagent_get\`, \`subagent_cancel\`.
- **Multi-query cited web research**: call \`browser_deep_research\` (set \`background: true\` for long runs) for automated multi-query browsing and synthesis with citations.
- **Quick inline parallel slices**: call \`spawn_subagent\` (or \`subagent_spawn\` with \`background: false\`) when 3–8 short slices should finish inside the current Run.

## 2. Scope & Deduplicate Inputs
- Normalize and deduplicate every target (canonical URLs, entity names, or distinct sub-questions) before spawning workers.
- Cap fan-out to focused batches (typically 3–8 workers) so each Sub-agent finishes within its step budget.
- Remember nesting depth is 1: Sub-agents cannot call \`spawn_subagent\`, \`subagent_spawn\`, \`browser_browse\`, or \`browser_deep_research\`.

## 3. Delegate Disjoint Slices
- Give each worker a concise \`label\` and an unambiguous \`task\` covering one disjoint slice.
- Require every worker to return:
  - Verified findings with source URLs/dates
  - Explicit status: \`ok\`, \`partial\`, or \`failed\` (with exact error or blocker)
  - No speculation when a page is paywalled, rate-limited, or unreachable

## 4. Aggregate & Report Coverage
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
      "Build scripted Event Hooks under hooks/scripts/ using MUSE_HOOK_STATE_FILE, event_hook_dry_run, and JSON protocol.",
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
      "Allowlisted SQLite tables (including M2/M3/M4), key columns, and query constraints for read-only muse_db diagnostics.",
    tags: ["muse_db", "sqlite", "diagnostics", "sql", "schema"],
    content: `# Muse DB Diagnostics Guide

Use \`muse_db\` for fast read-only inspection of Control Plane state when debugging Runs, Routines, Event Hooks, Spaces, Sub-agents, Goals, or maintenance loops.

## Security & Output Limits
- Single \`SELECT\` or \`WITH\` statement only (<= 4,000 chars); \`PRAGMA\`, DDL/DML, \`sqlite_master\`, and multi-statement queries are rejected.
- Output is capped at \`maxRows\` (default 50, max 100) and 32 KB UTF-8 JSON; select unique column aliases (no duplicate column names).
- All timestamps (\`*_at\`) are Unix epoch **milliseconds**; direct \`memories.embedding\` references are blocked and redacted to \`[redacted-vector]\`.
- Secret/auth/Sentinel tables (\`vault_secrets\`, \`website_credentials\`, \`owners\`, \`sessions\`, \`passkeys\`, \`sentinel_*\`, \`connector_*\`, \`provider_settings\`, \`custom_providers\`, \`push_subscriptions\`, \`notification_webhooks\`) are strictly blocked.

## Allowlisted Tables & Key Columns
- \`threads\`: \`id, kind, title, pinned, archived, last_read_at, created_at, updated_at\`
- \`messages\`: \`id, thread_id, role, content, status, run_id, tool_call_id, tool_name, input_tokens, output_tokens, created_at, updated_at\`
- \`runs\`: \`id, thread_id, status, title, summary, routine_id, event_hook_id, run_kind, error, input_tokens, output_tokens, created_at, started_at, completed_at\`
- \`run_steps\`: \`id, run_id, step_index, kind, status, provider, model, tool_name, input_tokens, output_tokens, detail, error, subagent_index, started_at, completed_at\`
- \`run_subagents\`: \`id, run_id, subagent_index, label, task, status, summary, input_tokens, output_tokens, started_at, completed_at\`
- \`background_subagents\`: \`id, thread_id, parent_run_id, worker_run_id, label, task, kind, status, status_phrase, summary, result_json, error, input_tokens, output_tokens, handoff_mode, handoff_run_id, created_at, started_at, completed_at, updated_at\`
- \`routines\`: \`id, name, schedule_type, cron_expression, run_at, timezone, thread_id, enabled, consecutive_failures, failure_threshold, paused_reason, last_run_id, last_status, last_error, next_run_at, completed_at\`
- \`event_hooks\`: \`id, name, kind, url, script_path, script_command, cron_expression, extract_mode, action_mode, thread_id, baseline_status, enabled, disable_after_run, consecutive_failures, backoff_until, trigger_count, last_checked_at, last_status, last_error, next_check_at\`
- \`event_hook_events\`: \`id, hook_id, kind, new_item_count, items, run_id, summary, created_at\`
- \`memories\`: \`id, content, category, pinned, source_thread_id, source_run_id, created_at, updated_at\`
- \`goals\`: \`id, title, description, kind, category, status, check_in_cron, routine_id, progress, last_check_in_at, created_at, updated_at\`
- \`goal_subgoals\`: \`id, goal_id, title, completed, sort_order, completed_at, created_at, updated_at\`
- \`goal_progress_entries\`: \`id, goal_id, entry_date, note, delta_percent, progress_percent, subgoal_id, source, run_id, created_at\`
- \`feed_posts\`: \`id, title, content, summary, url, source, category, tags, thread_id, run_id, liked, created_at\`
- \`ideas\`: \`id, category, title, description, prompt, status, source, created_at, updated_at\`
- \`artifacts\`: \`id, title, file_name, source_path, kind, mime_type, size, thread_id, run_id, created_at\`
- \`space_definitions\`: \`artifact_id, runtime_kind, actions_json, schema_sql, created_at, updated_at\`
- \`spaces_actions\`: \`id, artifact_id, action, caller, run_id, thread_id, input_json, result_json, status, error, duration_ms, created_at\`
- \`chat_widgets\`: \`id, thread_id, run_id, message_id, title, caption, html, height, kind, created_at\`
- \`system_files\`: \`path, content, created_at, updated_at\`
- \`notification_logs\`: \`id, channel, event, target, status, status_code, error, deep_link, thread_id, run_id, approval_id, created_at\`
- \`api_access_requests\`: \`id, thread_id, run_id, service_name, provider_kind, allowed_hosts_json, allowed_methods_json, header_name, header_prefix, vault_scope, vault_name, description, docs_url, status, standin_token_id, token_prefix, rejection_reason, created_at, updated_at, fulfilled_at\`
- \`forget_plans\`: \`id, thread_id, run_id, query, domains_json, targets_json, counts_json, status, expires_at, created_at, confirmed_at, result_json\`
- \`self_improvement_runs\`: \`id, trigger, tasks_json, status, summary, details_json, error, started_at, completed_at\`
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
      "Build static/fullstack Spaces (app.db, Control Plane Space actions), inline Widgets, Documents, and ui_sidebar layouts.",
    tags: ["artifacts", "spaces", "documents", "html", "museSpace", "fullstack", "widgets", "sidebar"],
    content: `# Artifacts, Documents & Interactive Spaces

Deliver durable outputs into the Owner's Library instead of dumping long walls of HTML or Markdown into chat messages.

## Choose the Right Tool
- **Static Interactive Space (\`create_space\`)**: standalone \`text/html\` mini-apps (trackers, calculators, checklists, Kanban boards, visualizations) shown in Library -> Spaces.
- **Fullstack Space (\`create_fullstack_space\`, alias \`artifact_create_web_fullstack\`)**: interactive HTML Space backed by an isolated per-Space SQLite \`app.db\` (\`schemaSql\`), \`initialState\`, and sandboxed Control Plane Space actions (\`actions\`).
  - Each action handler receives \`(ctx, input)\` with \`ctx.db\` (\`query\`, \`get\`, \`run\`, \`exec\`), \`ctx.state\` (\`get\`, \`set\`, \`patch\`), \`ctx.emit\`, \`ctx.artifact\`, \`ctx.tool\`, and \`ctx.inference\`.
  - Trigger actions live from agent Runs via \`invoke_space_action\` (alias \`artifact_invoke_action\`) and inspect definitions/history via \`list_space_actions\` (alias \`artifact_list_actions\`); emitted state pushes to open Space UI in real time.
- **Inline Chat Widget (\`widget_create_html_widget\`, alias \`create_html_widget\`)**: render a lightweight standalone HTML card (charts, KPIs, quick calculators, <= 512 KB) directly inside the current Thread without publishing a full Space; remove via \`widget_delete\`.
- **Sidebar Organization (\`ui_sidebar\`)**: list, pin, unpin, reorder, set icon, or rename Spaces in the Owner's left Rail.
- **Document (\`create_document\`)**: structured Markdown reports, specs, or summaries shown in Library -> Documents.
- **Publish File (\`publish_artifact\`)** & **In-Place Edit (\`update_artifact\`)**: publish binary/generated files (CSV, PDF, PNG) or revise an existing Document/Space without losing its ID or saved Space state.

## Critical Space Preview Rule
- **NEVER spin up a local \`python3 -m http.server 127.0.0.1\` (or any loopback HTTP server) and call \`browser_navigate("http://127.0.0.1:...")\` to preview a Space!**
- Spaces render natively inside Muse's Space viewer, and Sandbox Chromium routes through SentinelProxy where loopback HTTP servers fail with blank pages.
- To syntax-check or test JS logic before publishing, run \`node -e\` in Sandbox instead.

## Building & Updating Clean Spaces
- Keep HTML self-contained: inline CSS and vanilla JS with zero unapproved external CDN scripts or fonts.
- Give every interactive \`<input>\`, \`<textarea>\`, and \`<select>\` a stable \`id\` or \`name\` so Muse auto-persists form state.
- For structured app state, use \`window.museSpace.getState()\`, \`window.museSpace.setState(next)\`, and \`window.museSpace.patchState(patch)\` (guard with \`window.museSpace?.getState\`).
- Always call \`read_artifact({ artifactId })\` before \`update_artifact\` to preserve existing form \`id\`/\`name\` attributes and state keys.`,
  },
  {
    id: "muse-tools-playbook",
    name: "Muse Built-in Tools & Workflow Playbook",
    description:
      "Operate Muse Built-in Tools: Side Chats, concise Memory, async Sub-agents, API Access, two-phase Forget, Goals & Feed.",
    tags: ["tools", "workflow", "memory", "subagents", "forget", "goals", "credentials", "self-improvement"],
    content: `# Muse Built-in Tools & Workflow Playbook

Operate Muse Local's Built-in Tools cleanly and predictably across every Thread and Run.

## 1. Triage & Side Chats
- Keep quick single-turn answers, check-ins, and short clarifications in **Main Chat**.
- Spawn a clean **Side Chat** via \`create_side_chat\` for multi-step builds, deep research, or long iterative projects; use \`list_threads\`, \`read_thread_messages\`, and \`post_to_thread\` for cross-thread coordination.

## 2. Concise Memory vs Library vs System Files
- **\`memory_save\`** is strictly for concise, atomic personal entries about the **Owner** (identity, preferences, standing rules, contacts, long-term goals) — 1–2 crisp sentences (**<= 160 chars**).
- **NEVER** dump Artifact/Space specs or IDs, Routine/Event Hook schedules, transient web stats, or temporary tool errors into Memory.
- Store durable docs and apps in Library via \`create_document\`, \`create_space\`, or \`create_fullstack_space\`.
- Store persona, boundaries, conventions, and Heartbeat checklists in **System Files** (\`read_system_file\` / \`update_system_file\`).

## 3. Async Sub-agents
- Call \`subagent_spawn\` (non-blocking, default \`background: true\`) for long research, monitoring, or analysis so you reply to the Owner immediately while work continues asynchronously; track via \`subagent_list\`, \`subagent_get\`, \`subagent_cancel\`.
- Call \`spawn_subagent\` for quick inline parallel slices that should return within the current Run.

## 4. API Access & Two-Phase Forget
- For external API keys, call \`credentials_request_api_access\` and later \`credentials_check_api_access\` (or \`credentials_list_api_access_requests\`) to obtain a host-bound SentinelProxy \`muse_st_*\` Stand-in Token backed by Vault. **NEVER** ask the Owner to paste raw secrets into chat.
- For cross-domain cleanup, always preview exact matches and counts first with \`forget_plan\`, confirm scope with the Owner, and only then execute \`forget_confirm\` (or \`forget_cancel\` to abort).

## 5. Real Goals, Feed & Self-Improvement
- Track Goals with concrete milestones via \`goal_add_subgoal\`, \`goal_toggle_subgoal\`, \`goal_delete_subgoal\`, \`goal_list_subgoals\`, \`goal_log_progress\`, and \`goal_list_progress\` instead of guessing progress.
- Inspect and tune Feed curation via \`feed_prompt_get\`, \`feed_prompt_update\`, and \`feed_regenerate\` (plus \`publish_feed_post\`).
- Run bounded maintenance (memory consolidation, dossiers, curation, custom skill review) via \`self_improvement_run\` (configure via \`self_improvement_status\` / \`self_improvement_configure\`).

## 6. Quick Replies & Silent Runs
- Call \`present_options\` whenever offering 2–5 choices or a 1-click follow-up action; do not repeat the same choices as numbered prose.
- Call \`nothing_to_do\` on no-op Heartbeat, Routine, or Event Hook Runs so they complete silently without notification spam.`,
  },
  {
    id: "mcp-and-connectors",
    name: "MCP Servers & Connectors Guide",
    description:
      "Discover and operate MCP servers (SiYuan, Notion, GitHub, Linear) and Google Workspace with minimal Sentinel approvals.",
    tags: ["mcp", "connectors", "google", "siyuan", "custom-connectors", "sentinel", "approvals"],
    content: `# MCP Servers & Connectors Guide

Use this playbook whenever working with external MCP servers (such as SiYuan, Notion, GitHub, or Linear), Google Workspace, or custom API Connectors.

## 1. Discover Connected Servers & Load Schemas
- Call \`connector_search\` first to inspect connected Google Workspace status, enabled MCP servers, exact \`mcp_<server>_<tool>\` names, and custom docs under \`custom-connectors/\`.
- When deferred tool loading is active, call \`load_tool_namespace({ namespace: "mcp" })\` or \`load_tool_namespace({ namespace: "google" })\` before invoking deferred Connector tools so full parameter schemas are loaded.

## 2. Prefer Read-Only Discovery First
- Always start with read-only discovery actions (e.g. \`mcp_*_search\`, \`list\`, \`get\`, \`query\`, \`gmail_list_messages\`, \`calendar_list_events\`) to confirm exact IDs, notebook paths, page titles, or issue numbers before mutating anything.
- Read-only discovery minimizes unnecessary Sentinel \`ask\` approvals and avoids wrong-target writes.

## 3. Plan & Batch Writes to Avoid Approval Spam
- Plan multi-step updates up front and batch related mutations cleanly instead of firing scattered single-field writes that flood the Owner with approval prompts.
- Whenever a write tool requires a Sentinel \`ask\` Approval, clearly and concisely explain what will be written, the target resource, and why.

## 4. Document Reusable Connector Recipes
- Save proven multi-step MCP or external API recipes as Markdown playbooks under \`custom-connectors/<slug>/SKILL.md\` or \`custom-skills/<slug>/SKILL.md\` with YAML frontmatter including \`learned: true\` (e.g. exact notebook IDs, query syntax, rate limits, and pitfalls).
- Verify discovery immediately with \`connector_search\` or \`skill_search\` + \`read_skill\`.`,
  },
];
