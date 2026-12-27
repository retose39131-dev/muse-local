import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { McpToolAnnotations, PolicyEffect } from "@muse/shared";
import type { AgentToolRegistry } from "../../agent/tools.js";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { McpToolDefinition } from "./client.js";
import {
  isRecord,
  listMcpToolRows,
  policyConnectorFor,
  requireMcpServerRow,
  slugify,
  type McpServerRow,
  type McpToolRow,
} from "./mcp-store.js";
import { McpTransportError } from "./protocol.js";
import { createMcpAgentTool, type McpToolCaller } from "./tools.js";

export function describeMcpError(error: unknown): string {
  if (error instanceof McpTransportError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export interface McpToolBridgeOptions {
  db: MuseDatabase;
  sentinel: SentinelService;
  tools: AgentToolRegistry;
  clock: () => Date;
  callTool: McpToolCaller["callTool"];
}

/**
 * Bridges discovered MCP tools into the AgentToolRegistry: names and persists
 * tool rows, keeps Sentinel policies synchronized, and translates transport
 * errors for server status reporting.
 */
export class McpToolBridge {
  private readonly db: MuseDatabase;
  private readonly sentinel: SentinelService;
  private readonly tools: AgentToolRegistry;
  private readonly clock: () => Date;
  private readonly caller: McpToolCaller;
  private readonly registeredTools = new Map<string, Set<string>>();

  constructor(options: McpToolBridgeOptions) {
    this.db = options.db;
    this.sentinel = options.sentinel;
    this.tools = options.tools;
    this.clock = options.clock;
    this.caller = { callTool: options.callTool };
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  unregisterServerTools(serverId: string): void {
    const names = this.registeredTools.get(serverId);
    if (names) {
      for (const name of names) {
        this.tools.unregister(name);
      }
      this.registeredTools.delete(serverId);
      return;
    }
    for (const row of listMcpToolRows(this.db, serverId)) {
      this.tools.unregister(row.agentToolName);
    }
  }

  private generateAgentToolName(
    row: McpServerRow,
    toolName: string,
    existing: McpToolRow | undefined,
  ): string {
    if (existing && !this.tools.get(existing.agentToolName)) {
      return existing.agentToolName;
    }
    const base = `mcp_${slugify(row.name)}_${slugify(toolName)}`.slice(0, 64);
    if (!this.tools.get(base)) return base;
    const withId = `${base}_${row.id.slice(0, 6)}`.slice(0, 72);
    if (!this.tools.get(withId)) return withId;
    let suffix = 1;
    while (true) {
      const candidate = `${withId}_${suffix}`;
      if (!this.tools.get(candidate)) return candidate;
      suffix += 1;
    }
  }

  private ensureToolPolicy(
    row: McpServerRow,
    toolName: string,
    defaultEffect: PolicyEffect,
    existing: McpToolRow | undefined,
  ): { id: string; effect: PolicyEffect } {
    let policy = existing?.policyId
      ? this.sentinel.policies.get(existing.policyId)
      : null;
    if (!policy) {
      policy =
        this.sentinel.policies
          .list()
          .find(
            (candidate) =>
              candidate.connector === policyConnectorFor(row.id) &&
              candidate.action === toolName.toLowerCase(),
          ) ?? null;
    }
    const managedName = `MCP ${row.name}: ${toolName}`;
    if (!policy) {
      return this.sentinel.policies.create({
        name: managedName,
        effect: defaultEffect,
        connector: policyConnectorFor(row.id),
        action: toolName.toLowerCase(),
        description: "Auto-managed by MCP Connector",
      });
    }
    const wasDefault =
      !existing || policy.effect === (existing.defaultEffect as PolicyEffect);
    if (wasDefault && policy.effect !== defaultEffect) {
      return this.sentinel.policies.update(policy.id, {
        effect: defaultEffect,
      });
    }
    if (
      policy.name !== managedName &&
      policy.description === "Auto-managed by MCP Connector"
    ) {
      return this.sentinel.policies.update(policy.id, { name: managedName });
    }
    return policy;
  }

  syncDiscoveredTools(
    row: McpServerRow,
    discovered: McpToolDefinition[],
    register: boolean,
  ): void {
    this.unregisterServerTools(row.id);
    const existingRows = listMcpToolRows(this.db, row.id);
    const existingByName = new Map(
      existingRows.map((tool) => [tool.name, tool]),
    );
    const seenNames = new Set<string>();
    const registeredNames = new Set<string>();
    const now = this.nowMs();

    for (const tool of discovered) {
      const name = tool.name.trim();
      if (!name || seenNames.has(name)) continue;
      seenNames.add(name);
      const existing = existingByName.get(name);
      const annotations = isRecord(tool.annotations)
        ? (tool.annotations as McpToolAnnotations)
        : null;
      const readOnly =
        annotations?.readOnlyHint === true ||
        (tool as Record<string, unknown>).readOnlyHint === true;
      const defaultEffect: PolicyEffect = readOnly ? "allow" : "ask";
      const inputSchema = isRecord(tool.inputSchema)
        ? tool.inputSchema
        : { type: "object", properties: {} };
      const description =
        typeof tool.description === "string" ? tool.description : null;
      const agentToolName = this.generateAgentToolName(row, name, existing);
      const policy = this.ensureToolPolicy(row, name, defaultEffect, existing);
      const toolRow: McpToolRow = {
        id: existing?.id ?? randomUUID(),
        serverId: row.id,
        name,
        agentToolName,
        description,
        inputSchema: JSON.stringify(inputSchema),
        annotations: annotations ? JSON.stringify(annotations) : null,
        readOnly,
        defaultEffect,
        policyId: policy.id,
        discoveredAt: existing?.discoveredAt ?? now,
        updatedAt: now,
      };
      if (existing) {
        this.db
          .update(connectorMcpTools)
          .set({
            agentToolName: toolRow.agentToolName,
            description: toolRow.description,
            inputSchema: toolRow.inputSchema,
            annotations: toolRow.annotations,
            readOnly: toolRow.readOnly,
            defaultEffect: toolRow.defaultEffect,
            policyId: toolRow.policyId,
            updatedAt: toolRow.updatedAt,
          })
          .where(eq(connectorMcpTools.id, existing.id))
          .run();
      } else {
        this.db.insert(connectorMcpTools).values(toolRow).run();
      }
      if (register) {
        if (this.tools.get(agentToolName)) {
          this.tools.unregister(agentToolName);
        }
        this.tools.register(
          createMcpAgentTool({
            serverId: row.id,
            toolName: name,
            agentToolName,
            description,
            inputSchema,
            readOnly,
            caller: this.caller,
          }),
        );
        registeredNames.add(agentToolName);
      }
    }

    for (const existing of existingRows) {
      if (seenNames.has(existing.name)) continue;
      if (existing.policyId) {
        try {
          this.sentinel.policies.delete(existing.policyId);
        } catch {
          // Policy may already have been removed from Sentinel.
        }
      }
      this.db
        .delete(connectorMcpTools)
        .where(eq(connectorMcpTools.id, existing.id))
        .run();
    }

    if (register) {
      this.registeredTools.set(row.id, registeredNames);
    } else {
      this.registeredTools.delete(row.id);
    }
  }

  setToolPolicy(
    serverId: string,
    toolRef: string,
    effect: PolicyEffect,
  ): string {
    const row = requireMcpServerRow(this.db, serverId);
    const toolRows = listMcpToolRows(this.db, serverId);
    const tool =
      toolRows.find(
        (candidate) =>
          candidate.id === toolRef ||
          candidate.name === toolRef ||
          candidate.agentToolName === toolRef,
      ) ?? null;
    if (!tool) {
      throw new AppError(
        404,
        "MCP_TOOL_NOT_FOUND",
        `MCP tool ${toolRef} was not found`,
      );
    }
    let policy = tool.policyId
      ? this.sentinel.policies.get(tool.policyId)
      : null;
    if (!policy) {
      policy =
        this.sentinel.policies
          .list()
          .find(
            (candidate) =>
              candidate.connector === policyConnectorFor(row.id) &&
              candidate.action === tool.name.toLowerCase(),
          ) ?? null;
    }
    if (policy) {
      policy = this.sentinel.policies.update(policy.id, {
        effect,
        enabled: true,
      });
    } else {
      policy = this.sentinel.policies.create({
        name: `MCP ${row.name}: ${tool.name}`,
        effect,
        connector: policyConnectorFor(row.id),
        action: tool.name.toLowerCase(),
        description: "Auto-managed by MCP Connector",
      });
    }
    this.db
      .update(connectorMcpTools)
      .set({ policyId: policy.id, updatedAt: this.nowMs() })
      .where(eq(connectorMcpTools.id, tool.id))
      .run();
    return tool.id;
  }
}
