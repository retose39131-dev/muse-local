import {
  PRESENT_OPTIONS_TOOL_NAME,
  SPAWN_SUBAGENT_TOOL_NAME,
} from "../agent/control-tools.js";
import type { AgentToolRegistry } from "../agent/tools.js";

const ALLOWED_PREFIXES = [
  "sandbox_",
  "browser_",
  "gmail_",
  "calendar_",
  "mcp_",
  "mcporter_",
];

const READ_ONLY_OR_FOCUSED = new Set<string>([
  "web_search",
  "web_fetch",
  "list_artifacts",
  "read_artifact",
  "delete_artifact",
  "publish_artifact",
  "create_space",
  "create_document",
  "memory_search",
  "list_system_files",
  "read_system_file",
  "list_threads",
  "list_goals",
  "list_feed_posts",
  "list_ideas",
]);

const DENIED = new Set<string>([
  SPAWN_SUBAGENT_TOOL_NAME,
  PRESENT_OPTIONS_TOOL_NAME,
  "browser_browse",
  "browser_deep_research",
  "forget_confirm",
  "credentials_check_api_access",
  "self_improvement_configure",
]);

/**
 * Resolves the tool allow-list for Sub-agents: workspace/browser/connector
 * capabilities and focused read-only control tools, excluding top-level
 * control-plane mutations and nested Sub-agent spawning.
 */
export function subagentAllowedToolNames(
  tools: AgentToolRegistry,
): Set<string> {
  const allowed = new Set<string>();
  for (const tool of tools.list()) {
    if (DENIED.has(tool.name)) continue;
    if (ALLOWED_PREFIXES.some((prefix) => tool.name.startsWith(prefix))) {
      allowed.add(tool.name);
      continue;
    }
    if (READ_ONLY_OR_FOCUSED.has(tool.name)) {
      allowed.add(tool.name);
      continue;
    }
    // Focused custom execution tools are scoped by their Sentinel action
    // target/access so top-level control-plane mutations stay out.
    try {
      const action = tool.buildAction({});
      if (action.kind === "tool") {
        if (
          action.target === "sandbox" ||
          action.target === "browser" ||
          action.target === "artifact" ||
          action.target === "gmail" ||
          action.target === "calendar"
        ) {
          allowed.add(tool.name);
        }
      } else if (action.kind === "http" && action.access === "read") {
        allowed.add(tool.name);
      }
    } catch {
      // Tools that need structured params to describe their action stay
      // unavailable unless explicitly allow-listed above.
    }
  }
  return allowed;
}
