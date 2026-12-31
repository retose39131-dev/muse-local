import { detectPromptInjection } from "../sentinel/prompt-injection.js";
import type { SkillSummary, SkillsService } from "./service.js";

const MAX_SKILL_ID_CHARS = 120;
const MAX_SKILL_DESCRIPTION_CHARS = 120;
const DEFAULT_MAX_CUSTOM_SKILLS = 20;
const MAX_MCP_SERVERS_IN_PROMPT = 20;
const MAX_SAMPLE_TOOLS_PER_SERVER = 4;
const MAX_CONNECTOR_NAME_CHARS = 80;
const MAX_TOOL_NAME_CHARS = 80;

const REDACTED_CUSTOM_SKILL_DESCRIPTION =
  "Custom workspace skill (inspect safely via read_skill)";
const INVISIBLE_CHARS_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const ALLOWED_MCP_STATUSES = new Set([
  "connected",
  "connecting",
  "starting",
  "disconnected",
  "error",
  "stopped",
]);

export interface FormatSkillsCatalogOptions {
  maxCustom?: number;
}

export interface ConnectorPromptMcpTool {
  agentToolName: string;
  readOnly?: boolean;
}

export interface ConnectorPromptMcpServer {
  name: string;
  status: string;
  enabled: boolean;
  tools: ReadonlyArray<ConnectorPromptMcpTool>;
}

export interface ConnectorsPromptSummaryInput {
  google?: {
    connected: boolean;
    accountEmail?: string | null;
  };
  mcpServers?: ReadonlyArray<ConnectorPromptMcpServer>;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sanitizeInlineText(raw: string, maxChars: number): string {
  const collapsed = raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (collapsed.length <= maxChars) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function sanitizeCodeToken(raw: string, maxChars: number): string {
  const cleaned = raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(/[\x00-\x1f\x7f`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length <= maxChars
    ? cleaned
    : cleaned.slice(0, maxChars).trimEnd();
}

function hasInjection(raw: string, cleaned: string): boolean {
  const normalizedRaw = raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(/[\x00-\x1f\x7f`]+/g, " ");
  return (
    detectPromptInjection(raw).detected ||
    (normalizedRaw !== raw && detectPromptInjection(normalizedRaw).detected) ||
    (cleaned !== normalizedRaw && detectPromptInjection(cleaned).detected)
  );
}

function sanitizeMcpServerName(raw: string): string {
  const cleanName = sanitizeInlineText(raw, MAX_CONNECTOR_NAME_CHARS);
  if (!cleanName) return "";
  return hasInjection(raw, cleanName) ? "mcp-server" : cleanName;
}

function sanitizeMcpStatus(raw: string): string {
  const cleaned = sanitizeCodeToken(raw, 32).toLowerCase();
  if (!cleaned || hasInjection(raw, cleaned)) return "unknown";
  return ALLOWED_MCP_STATUSES.has(cleaned) ? cleaned : "unknown";
}

function formatSkillDescription(skill: SkillSummary, cleanId: string): string {
  const descRaw = skill.description.trim();
  const nameRaw = skill.name.trim();
  const descClean = descRaw
    ? sanitizeInlineText(descRaw, MAX_SKILL_DESCRIPTION_CHARS)
    : "";
  const nameClean = nameRaw
    ? sanitizeInlineText(nameRaw, MAX_SKILL_DESCRIPTION_CHARS)
    : "";
  const rawDescription = descClean ? descRaw : nameClean ? nameRaw : cleanId;
  const cleanDescription = descClean || nameClean || cleanId;
  if (
    skill.source === "custom" &&
    (hasInjection(skill.description, descClean) ||
      hasInjection(rawDescription, cleanDescription))
  ) {
    return REDACTED_CUSTOM_SKILL_DESCRIPTION;
  }
  return cleanDescription;
}

/**
 * Formats a compact, deterministic, prompt-cache-friendly catalog of available
 * built-in and custom Muse Skills for injection into the system prompt.
 */
export function formatSkillsCatalogForPrompt(
  skills: readonly SkillSummary[],
  options: FormatSkillsCatalogOptions = {},
): string | null {
  if (skills.length === 0) return null;

  const maxCustom =
    options.maxCustom === undefined || !Number.isFinite(options.maxCustom)
      ? DEFAULT_MAX_CUSTOM_SKILLS
      : Math.max(0, Math.trunc(options.maxCustom));

  const deduped = new Map<string, { id: string; skill: SkillSummary }>();
  for (const skill of skills) {
    const cleanId = sanitizeCodeToken(skill.id, MAX_SKILL_ID_CHARS);
    if (!cleanId) continue;
    if (skill.source === "custom" && hasInjection(skill.id, cleanId)) {
      continue;
    }
    const key = cleanId.toLowerCase();
    const existing = deduped.get(key);
    if (!existing || (existing.skill.source !== "builtin" && skill.source === "builtin")) {
      deduped.set(key, { id: cleanId, skill });
    }
  }

  const builtins: Array<{ id: string; skill: SkillSummary }> = [];
  const customs: Array<{ id: string; skill: SkillSummary }> = [];
  for (const entry of deduped.values()) {
    if (entry.skill.source === "builtin") builtins.push(entry);
    else customs.push(entry);
  }

  builtins.sort((a, b) => compareAscii(a.id, b.id));
  customs.sort((a, b) => compareAscii(a.id, b.id));

  const visibleCustoms = customs.slice(0, maxCustom);
  const omittedCustomCount = Math.max(0, customs.length - visibleCustoms.length);

  if (builtins.length === 0 && visibleCustoms.length === 0) return null;

  const lines: string[] = [
    "Available Muse Skills (call `read_skill({ skillId })` to load the full playbook):",
  ];
  for (const { id, skill } of [...builtins, ...visibleCustoms]) {
    const description = formatSkillDescription(skill, id);
    lines.push(`- \`${id}\` (${skill.source}): ${description}`);
  }
  if (omittedCustomCount > 0) {
    const noun = omittedCustomCount === 1 ? "skill" : "skills";
    lines.push(
      `(+${omittedCustomCount} more custom ${noun} — call \`skill_search\` to browse)`,
    );
  }
  lines.push(
    "Before performing a specialized workflow matching any skill above, call `read_skill({ skillId })` first and follow its playbook.",
  );
  return lines.join("\n");
}

function formatMcpServerLine(
  server: ConnectorPromptMcpServer,
  safeName: string,
  safeStatus: string,
): string {
  const dedupedTools = new Map<string, boolean>();
  for (const tool of server.tools) {
    const cleanTool = sanitizeCodeToken(tool.agentToolName, MAX_TOOL_NAME_CHARS);
    if (!cleanTool || hasInjection(tool.agentToolName, cleanTool)) continue;
    const prevReadOnly = dedupedTools.get(cleanTool) ?? false;
    dedupedTools.set(cleanTool, prevReadOnly || tool.readOnly === true);
  }

  const orderedTools = [...dedupedTools.entries()]
    .map(([name, readOnly]) => ({ name, readOnly }))
    .sort((a, b) =>
      a.readOnly !== b.readOnly
        ? a.readOnly
          ? -1
          : 1
        : compareAscii(a.name, b.name),
    );

  const totalTools = orderedTools.length;
  const toolCountLabel = `${totalTools} ${totalTools === 1 ? "tool" : "tools"}`;
  if (totalTools === 0) {
    return `- MCP: ${safeName} (${safeStatus}, 0 tools)`;
  }

  const sample = orderedTools
    .slice(0, MAX_SAMPLE_TOOLS_PER_SERVER)
    .map((entry) => entry.name);
  const ellipsis = totalTools > sample.length ? ", ..." : "";
  return `- MCP: ${safeName} (${safeStatus}, ${toolCountLabel}; e.g. ${sample.join(", ")}${ellipsis})`;
}

/**
 * Formats a compact, deterministic summary of connected Google Workspace and
 * enabled MCP Connector servers for injection into the system prompt.
 */
export function formatConnectorsSummaryForPrompt(
  input: ConnectorsPromptSummaryInput,
): string | null {
  const entries: string[] = [];

  if (input.google?.connected) {
    const rawEmail = input.google.accountEmail?.trim() ?? "";
    const cleanEmail = rawEmail
      ? sanitizeInlineText(rawEmail, MAX_CONNECTOR_NAME_CHARS)
      : "";
    const safeEmail =
      cleanEmail && !hasInjection(rawEmail, cleanEmail) ? cleanEmail : "";
    const statusLabel = safeEmail ? `connected as ${safeEmail}` : "connected";
    entries.push(
      `- Google Workspace (${statusLabel}): Gmail & Calendar tools (e.g. gmail_list_messages, gmail_search_messages, calendar_list_events)`,
    );
  }

  const enabledServers = (input.mcpServers ?? [])
    .filter((server) => server.enabled)
    .map((server) => ({
      server,
      safeName: sanitizeMcpServerName(server.name),
      safeStatus: sanitizeMcpStatus(server.status),
    }))
    .filter((item) => item.safeName.length > 0)
    .sort(
      (a, b) =>
        compareAscii(a.safeName.toLowerCase(), b.safeName.toLowerCase()) ||
        compareAscii(a.safeName, b.safeName) ||
        compareAscii(a.safeStatus, b.safeStatus),
    );

  const visibleServers = enabledServers.slice(0, MAX_MCP_SERVERS_IN_PROMPT);
  const omittedServers = Math.max(0, enabledServers.length - visibleServers.length);

  for (const { server, safeName, safeStatus } of visibleServers) {
    entries.push(formatMcpServerLine(server, safeName, safeStatus));
  }

  if (entries.length === 0) return null;

  const lines: string[] = [
    "Configured external Connectors & MCP servers:",
    ...entries,
  ];
  if (omittedServers > 0) {
    const noun = omittedServers === 1 ? "server" : "servers";
    lines.push(
      `(+${omittedServers} more enabled MCP ${noun} — call \`connector_search\` to inspect all)`,
    );
  }
  lines.push(
    'Call `connector_search` to discover all Connector tools (or `load_tool_namespace` when deferred), and read `read_skill({ skillId: "mcp-and-connectors" })` before multi-step or write workflows.',
  );
  return lines.join("\n");
}

/**
 * Builds runtime providers for ChatOrchestrator to inject deterministic Skills
 * and connected Connectors/MCP summaries into every Run's system prompt.
 */
export function createPromptCatalogProviders(deps: {
  skills: Pick<SkillsService, "list">;
  connectors?: { getStatus: (origin: string) => { connected: boolean; accountEmail?: string | null } };
  mcp?: { listServers: () => ReadonlyArray<ConnectorPromptMcpServer> };
}): {
  skillsCatalogProvider: (signal?: AbortSignal) => Promise<string | null>;
  connectorsSummaryProvider: () => string | null;
} {
  return {
    skillsCatalogProvider: async (signal?: AbortSignal) => {
      try {
        const list = await deps.skills.list(signal);
        return formatSkillsCatalogForPrompt(list);
      } catch {
        return null;
      }
    },
    connectorsSummaryProvider: () => {
      try {
        const google = deps.connectors?.getStatus("");
        const mcpServers = deps.mcp?.listServers();
        return formatConnectorsSummaryForPrompt({
          ...(google ? { google: { connected: google.connected, accountEmail: google.accountEmail } } : {}),
          ...(mcpServers ? { mcpServers } : {}),
        });
      } catch {
        return null;
      }
    },
  };
}
