import { z } from "zod";
import type { LlmToolDescriptor } from "../llm/gateway.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  ToolExecutionError,
  type AgentTool,
  type AgentToolRegistry,
} from "./tools.js";

export const LOAD_TOOL_NAMESPACE_TOOL_NAME = "load_tool_namespace";
export const LOAD_TOOL_NAMESPACE_ALIAS = "tool_search_load_tool_namespace";

export const TOOL_NAMESPACES = [
  "core",
  "sandbox",
  "web",
  "threads",
  "memory",
  "browser",
  "system_files",
  "artifacts",
  "goals",
  "feed",
  "ideas",
  "routines",
  "hooks",
  "google",
  "mcp",
  "diagnostics",
] as const;

export type ToolNamespace = (typeof TOOL_NAMESPACES)[number];

const EAGER_NAMESPACES = new Set<ToolNamespace>([
  "core",
  "sandbox",
  "web",
  "threads",
  "memory",
]);

const NAMESPACE_DESCRIPTIONS: Record<ToolNamespace, string> = {
  core: "Core Run controls: options, sub-agents, todos, silent completion, reactions, namespace/skill/connector discovery",
  sandbox: "Isolated Sandbox workspace file read/write/edit/glob and shell execution",
  web: "Sentinel-governed public web search and page fetch",
  threads: "Create, list, read, update and post across Main Chat and Side Chat Threads",
  memory: "Search, save and forget durable Owner Memory entries",
  browser: "Sandbox Chromium navigation, snapshots, clicks, form fills, screenshots, downloads and uploads",
  system_files: "List, read and update core System Files (SOUL.md, USER.md, HEARTBEAT.md, MEMORY.md, etc.)",
  artifacts: "Publish, create, read, update and delete Library Documents, interactive/fullstack HTML Spaces, inline chat Widgets, and sidebar Space order",
  goals: "List, create, update and delete Owner Goals, subgoals and dated progress entries",
  feed: "Publish, list, delete, configure prompt guidance and regenerate structured Owner Feed briefings",
  ideas: "List, create and dismiss personalized Owner Ideas",
  routines: "Create, inspect, run, pause and manage Cron Routines and one-shot Reminders",
  hooks: "Create, dry-run, check, pause and manage stateful HTTP and scripted Event Hooks",
  google: "Connected Google Workspace Gmail and Calendar read/write tools",
  mcp: "External MCP Connector server tools",
  diagnostics: "Read-only bounded SQLite diagnostics via muse_db",
};

const CORE_TOOL_NAMES = new Set([
  "present_options",
  "spawn_subagent",
  "subagent_spawn",
  "subagent_list",
  "subagent_get",
  "subagent_cancel",
  "todo_write",
  "todo_read",
  "nothing_to_do",
  "muse_nothing_to_do",
  "react_to_user_message",
  "muse_react_to_user_message",
  LOAD_TOOL_NAMESPACE_TOOL_NAME,
  LOAD_TOOL_NAMESPACE_ALIAS,
  "skill_search",
  "muse_skill_search",
  "read_skill",
  "muse_read_skill",
  "connector_search",
  "muse_connector_search",
  "credentials_request_api_access",
  "credentials_list_api_access_requests",
  "credentials_check_api_access",
  "forget_plan",
  "forget_confirm",
  "forget_cancel",
  "self_improvement_status",
  "self_improvement_configure",
  "self_improvement_run",
]);

const THREAD_TOOL_NAMES = new Set([
  "create_side_chat",
  "list_threads",
  "post_to_thread",
  "update_thread",
  "read_thread_messages",
  "chat_read_messages",
]);

const ARTIFACT_TOOL_NAMES = new Set([
  "create_space",
  "create_document",
  "create_fullstack_space",
  "invoke_space_action",
  "list_space_actions",
  "create_html_widget",
  "ui_sidebar",
]);

const KNOWN_NAMESPACE_SET = new Set<string>(TOOL_NAMESPACES);
const DEFAULT_MAX_TRACKED_RUNS = 256;

export interface ToolNamespaceInfo {
  namespace: ToolNamespace;
  description: string;
  deferred: boolean;
  toolCount: number;
  toolNames: string[];
}

export interface ToolNamespaceCatalogOptions {
  maxTrackedRuns?: number;
}

export interface DescriptorsForRunOptions {
  deferredMode?: boolean;
}

export function isToolNamespace(value: string): value is ToolNamespace {
  return KNOWN_NAMESPACE_SET.has(value);
}

/**
 * Deterministically maps any registered AgentTool name to its Muse domain
 * namespace. Explicit prefix/exact domains precede substring rules so names
 * such as `mcp_notion_create_goal` stay under `mcp`.
 */
export function classifyToolNamespace(toolName: string): ToolNamespace {
  const name = toolName.trim().toLowerCase();
  if (CORE_TOOL_NAMES.has(name)) return "core";
  if (name === "muse_db") return "diagnostics";
  if (name.startsWith("mcp_") || name.startsWith("mcporter_")) return "mcp";
  if (name.startsWith("gmail_") || name.startsWith("calendar_")) return "google";
  if (name.startsWith("browser_")) return "browser";
  if (name.startsWith("sandbox_") || name === "muse_edit") return "sandbox";
  if (name === "web_search" || name === "web_fetch") return "web";
  if (THREAD_TOOL_NAMES.has(name)) return "threads";
  if (name.startsWith("memory_")) return "memory";
  if (name.includes("_system_file")) return "system_files";
  if (
    name.includes("artifact") ||
    name.startsWith("widget_") ||
    ARTIFACT_TOOL_NAMES.has(name)
  ) {
    return "artifacts";
  }
  if (name.includes("_goal") || name.startsWith("goal_")) return "goals";
  if (name.includes("_feed_post") || name.startsWith("feed_")) return "feed";
  if (name.includes("_idea")) return "ideas";
  if (name.includes("routine") || name.includes("reminder") || name.startsWith("cron_")) {
    return "routines";
  }
  if (name.includes("event_hook") || name.startsWith("hooks_")) return "hooks";
  return "core";
}

export class ToolNamespaceCatalog {
  private readonly registry: AgentToolRegistry;
  private readonly maxTrackedRuns: number;
  private readonly loadedByRun = new Map<string, Set<ToolNamespace>>();

  constructor(registry: AgentToolRegistry, options: ToolNamespaceCatalogOptions = {}) {
    this.registry = registry;
    this.maxTrackedRuns = Math.max(
      1,
      Math.trunc(options.maxTrackedRuns ?? DEFAULT_MAX_TRACKED_RUNS),
    );
  }

  private recordLoaded(runId: string, namespace: ToolNamespace): void {
    const existing = this.loadedByRun.get(runId);
    if (existing) {
      this.loadedByRun.delete(runId);
      existing.add(namespace);
      this.loadedByRun.set(runId, existing);
      return;
    }
    this.loadedByRun.set(runId, new Set([namespace]));
    while (this.loadedByRun.size > this.maxTrackedRuns) {
      const oldest = this.loadedByRun.keys().next().value;
      if (oldest === undefined) break;
      this.loadedByRun.delete(oldest);
    }
  }

  clearRun(runId: string): void {
    this.loadedByRun.delete(runId);
  }

  listNamespaces(): ToolNamespaceInfo[] {
    const grouped = new Map<ToolNamespace, string[]>();
    for (const tool of this.registry.list()) {
      const ns = classifyToolNamespace(tool.name);
      const bucket = grouped.get(ns);
      if (bucket) bucket.push(tool.name);
      else grouped.set(ns, [tool.name]);
    }
    const result: ToolNamespaceInfo[] = [];
    for (const namespace of TOOL_NAMESPACES) {
      const toolNames = grouped.get(namespace);
      if (!toolNames?.length) continue;
      result.push({
        namespace,
        description: NAMESPACE_DESCRIPTIONS[namespace],
        deferred: !EAGER_NAMESPACES.has(namespace),
        toolCount: toolNames.length,
        toolNames,
      });
    }
    return result;
  }

  loadNamespace(namespace: string, runId?: string): LlmToolDescriptor[] {
    const normalized = namespace.trim().toLowerCase();
    if (!isToolNamespace(normalized)) {
      const available = this.listNamespaces().map((e) => e.namespace).join(", ");
      throw new Error(
        `Unknown tool namespace "${namespace}". Available namespaces: ${available || TOOL_NAMESPACES.join(", ")}`,
      );
    }
    if (runId?.trim()) this.recordLoaded(runId.trim(), normalized);
    return this.registry
      .descriptors()
      .filter((d) => classifyToolNamespace(d.name) === normalized);
  }

  descriptorsForRun(
    runId: string,
    options: DescriptorsForRunOptions = {},
  ): LlmToolDescriptor[] {
    const all = this.registry.descriptors();
    if (!options.deferredMode) return all;
    const loaded = this.loadedByRun.get(runId);
    return all.filter((d) => {
      const ns = classifyToolNamespace(d.name);
      return EAGER_NAMESPACES.has(ns) || (loaded?.has(ns) ?? false);
    });
  }

  formatNamespaceSummary(): string {
    const deferred = this.listNamespaces().filter((e) => e.deferred);
    if (deferred.length === 0) return "";
    return [
      "Deferred tool namespaces available on demand via `load_tool_namespace`:",
      ...deferred.map((e) => `- \`${e.namespace}\` (${e.toolCount} tools): ${e.description}`),
      "Call `load_tool_namespace({ namespace: \"<name>\" })` to load full schemas, or omit `namespace` to list all namespaces.",
    ].join("\n");
  }
}

const loadNamespaceParamsSchema = z.object({
  namespace: z.string().trim().max(64).optional(),
});

function namespaceToolAction(params: Record<string, unknown>): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method: LOAD_TOOL_NAMESPACE_TOOL_NAME,
    access: "read",
    params,
  };
}

export function createToolNamespaceTools(catalog: ToolNamespaceCatalog): AgentTool[] {
  const buildTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for load_tool_namespace. " : ""}Discover or lazy-load full tool schemas for a deferred Muse tool namespace (browser, artifacts, goals, feed, ideas, routines, hooks, google, mcp, system_files, diagnostics). Omit namespace or pass "list" to inspect all namespaces.`,
    paramsSchema: loadNamespaceParamsSchema,
    buildAction: (params) => namespaceToolAction(params),
    describeStep(params) {
      const ns = typeof params.namespace === "string" ? params.namespace.trim() : "";
      return ns && ns.toLowerCase() !== "list"
        ? `加载工具命名空间「${ns}」`
        : "列出工具命名空间";
    },
    async execute(params, context) {
      const raw = typeof params.namespace === "string" ? params.namespace.trim() : "";
      if (!raw || raw.toLowerCase() === "list") {
        const namespaces = catalog.listNamespaces();
        return {
          namespaces,
          count: namespaces.length,
          summary: catalog.formatNamespaceSummary(),
        };
      }
      const normalized = raw.toLowerCase();
      try {
        const tools = catalog.loadNamespace(normalized, context.runId);
        return {
          namespace: normalized,
          description: isToolNamespace(normalized) ? NAMESPACE_DESCRIPTIONS[normalized] : "",
          loaded: true,
          toolCount: tools.length,
          tools,
        };
      } catch (error) {
        throw new ToolExecutionError(error instanceof Error ? error.message : String(error));
      }
    },
  });

  return [
    buildTool(LOAD_TOOL_NAMESPACE_TOOL_NAME),
    buildTool(LOAD_TOOL_NAMESPACE_ALIAS, true),
  ];
}
