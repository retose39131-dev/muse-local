import { z } from "zod";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString } from "../agent/tool-utils.js";
import { GOOGLE_CONNECTOR_TOOL_NAMES } from "../connectors/google-tool-shared.js";
import type { McpConnectorService } from "../connectors/mcp/service.js";
import type { GoogleWorkspaceConnectorService } from "../connectors/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  extractMarkdownHeading,
  extractMarkdownSummary,
  parseSkillFrontmatter,
  resolveNestedDocPath,
  type SkillsService,
} from "./service.js";

export const SKILL_AND_DISCOVERY_TOOL_NAMES = {
  skillSearch: "skill_search",
  skillSearchAlias: "muse_skill_search",
  readSkill: "read_skill",
  readSkillAlias: "muse_read_skill",
  connectorSearch: "connector_search",
  connectorSearchAlias: "muse_connector_search",
} as const;

const CUSTOM_CONNECTORS_DIR = "custom-connectors";
const MAX_CUSTOM_CONNECTORS = 20;
const MAX_CONNECTOR_DOC_CHARS = 8_192;

export interface SkillsAndDiscoveryToolsDeps {
  skills: SkillsService;
  connectors?: Pick<GoogleWorkspaceConnectorService, "getStatus">;
  mcp?: Pick<McpConnectorService, "listServers">;
  sandboxClient?: SandboxClientLike;
}

export interface DiscoveredConnector {
  id: string;
  kind: "google_workspace" | "mcp" | "custom";
  name: string;
  status: string;
  configured?: boolean;
  connected?: boolean;
  enabled?: boolean;
  transport?: string;
  accountEmail?: string | null;
  path?: string;
  description?: string;
  tools: string[];
}

function agentReadAction(
  method: string,
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method,
    access: "read",
    params,
  };
}

function createAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return (
    signal?.aborted === true ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function discoverCustomConnectors(
  sandboxClient: SandboxClientLike | undefined,
  signal?: AbortSignal,
): Promise<DiscoveredConnector[]> {
  if (signal?.aborted) throw createAbortError();
  if (!sandboxClient?.isConfigured() || typeof sandboxClient.glob !== "function") {
    return [];
  }
  const safeGlob = async (pattern: string): Promise<string[]> => {
    try {
      const res = await sandboxClient.glob!(pattern, CUSTOM_CONNECTORS_DIR, { signal });
      return Array.isArray(res.matches) ? res.matches : [];
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      return [];
    }
  };
  const [skillDocs, readmeDocs] = await Promise.all([
    safeGlob("**/SKILL.md"),
    safeGlob("**/README.md"),
  ]);
  const bySlug = new Map<string, string>();
  for (const raw of [...skillDocs, ...readmeDocs]) {
    const parsed = resolveNestedDocPath(raw, CUSTOM_CONNECTORS_DIR, ["SKILL.md", "README.md"]);
    if (!parsed || bySlug.has(parsed.slug)) continue;
    bySlug.set(parsed.slug, parsed.workspacePath);
    if (bySlug.size >= MAX_CUSTOM_CONNECTORS) break;
  }

  const results: DiscoveredConnector[] = [];
  for (const [slug, workspacePath] of bySlug) {
    if (signal?.aborted) throw createAbortError();
    try {
      const file = await sandboxClient.readFile(workspacePath, { signal });
      const fm = parseSkillFrontmatter(file.content.slice(0, MAX_CONNECTOR_DOC_CHARS));
      results.push({
        id: slug,
        kind: "custom",
        name: fm.name ?? extractMarkdownHeading(fm.body, slug),
        status: "documented",
        path: workspacePath,
        description:
          fm.description ??
          extractMarkdownSummary(fm.body, `Custom connector documentation (${workspacePath})`),
        tools: [],
      });
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      // Ignore unreadable custom connector doc.
    }
  }
  return results;
}

function matchesConnectorQuery(connector: DiscoveredConnector, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    connector.id,
    connector.kind,
    connector.name,
    connector.status,
    connector.accountEmail ?? "",
    connector.path ?? "",
    connector.description ?? "",
    ...connector.tools,
  ]
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function createSkillsAndDiscoveryTools(
  deps: SkillsAndDiscoveryToolsDeps,
): AgentTool[] {
  const skillSearchSchema = z.object({
    query: z.string().trim().max(500).optional(),
    q: z.string().trim().max(500).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  });
  const readSkillSchema = z.object({
    skillId: z.string().trim().min(1).max(200).optional(),
    id: z.string().trim().min(1).max(200).optional(),
    name: z.string().trim().min(1).max(200).optional(),
  });
  const connectorSearchSchema = z.object({
    query: z.string().trim().max(500).optional(),
    q: z.string().trim().max(500).optional(),
  });

  const makeSkillSearch = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for skill_search. " : ""}Search built-in Muse skills and custom workspace skills under custom-skills/*/SKILL.md by keyword or tag.`,
    paramsSchema: skillSearchSchema,
    buildAction: (params) => agentReadAction("skill_search", params),
    describeStep: (params) => {
      const q = pickString(params, ["query", "q"]);
      return q ? `搜索技能：「${q}」` : "列出可用技能";
    },
    async execute(params, context) {
      const query = pickString(params, ["query", "q"]);
      const limit = typeof params.limit === "number" ? params.limit : 10;
      const skills = await deps.skills.search(query, limit, context.signal);
      return { query, skills, count: skills.length };
    },
  });

  const makeReadSkill = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for read_skill. " : ""}Read the full SKILL.md playbook for a built-in or Sandbox custom skill by skillId, id, or name.`,
    paramsSchema: readSkillSchema,
    buildAction: (params) => agentReadAction("read_skill", params),
    describeStep: (params) => {
      const ref = pickString(params, ["skillId", "id", "name"]);
      return ref ? `读取技能「${ref}」` : "读取技能";
    },
    async execute(params, context) {
      const ref = pickString(params, ["skillId", "id", "name"]);
      if (!ref) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: skillId is required");
      }
      const doc = await deps.skills.read(ref, context.signal);
      if (!doc) {
        throw new ToolExecutionError(`SKILL_NOT_FOUND: Skill "${ref}" was not found`);
      }
      return doc;
    },
  });

  const makeConnectorSearch = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for connector_search. " : ""}Discover connected Google Workspace status/tools, configured MCP servers/tools, and custom connector docs under custom-connectors/.`,
    paramsSchema: connectorSearchSchema,
    buildAction: (params) => agentReadAction("connector_search", params),
    describeStep: (params) => {
      const q = pickString(params, ["query", "q"]);
      return q ? `搜索连接器：「${q}」` : "发现可用连接器";
    },
    async execute(params, context) {
      const query = pickString(params, ["query", "q"]);
      const discovered: DiscoveredConnector[] = [];

      if (deps.connectors) {
        try {
          const status = deps.connectors.getStatus("");
          discovered.push({
            id: status.id,
            kind: "google_workspace",
            name: status.name,
            status: status.status,
            configured: status.configured,
            connected: status.connected,
            accountEmail: status.accountEmail,
            tools: Object.values(GOOGLE_CONNECTOR_TOOL_NAMES),
          });
        } catch {
          // Best-effort discovery.
        }
      }

      if (deps.mcp) {
        try {
          for (const server of deps.mcp.listServers()) {
            discovered.push({
              id: server.id,
              kind: "mcp",
              name: server.name,
              status: server.status,
              enabled: server.enabled,
              transport: server.transport,
              tools: server.tools.map((t) => t.agentToolName),
            });
          }
        } catch {
          // Best-effort discovery.
        }
      }

      discovered.push(
        ...(await discoverCustomConnectors(deps.sandboxClient, context.signal)),
      );
      const connectors = discovered.filter((e) => matchesConnectorQuery(e, query));
      return { query, connectors, count: connectors.length };
    },
  });

  return [
    makeSkillSearch(SKILL_AND_DISCOVERY_TOOL_NAMES.skillSearch),
    makeSkillSearch(SKILL_AND_DISCOVERY_TOOL_NAMES.skillSearchAlias, true),
    makeReadSkill(SKILL_AND_DISCOVERY_TOOL_NAMES.readSkill),
    makeReadSkill(SKILL_AND_DISCOVERY_TOOL_NAMES.readSkillAlias, true),
    makeConnectorSearch(SKILL_AND_DISCOVERY_TOOL_NAMES.connectorSearch),
    makeConnectorSearch(SKILL_AND_DISCOVERY_TOOL_NAMES.connectorSearchAlias, true),
  ];
}
