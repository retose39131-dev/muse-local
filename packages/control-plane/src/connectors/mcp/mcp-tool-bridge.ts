import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { PolicyEffect } from "@muse/shared";
import type { AgentToolRegistry } from "../../agent/tools.js";
import type { MuseDatabase } from "../../db/client.js";
import { connectorMcpTools } from "../../db/schema.js";
import { AppError } from "../../errors.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { McpToolDefinition } from "./client.js";
import {
  listMcpToolRows,
  policyConnectorFor,
  requireMcpServerRow,
  type McpServerRow,
  type McpToolRow,
} from "./mcp-store.js";
import {
  MCP_MANAGED_POLICY_DESCRIPTION,
  findMcpToolRow,
  formatManagedMcpPolicyName,
  generateAgentToolName,
  normalizeDiscoveredMcpTool,
  resolveMcpToolPolicy,
  syncManagedMcpToolPolicy,
} from "./mcp-tool-bridge-helpers.js";
import { createMcpAgentTool, type McpToolCaller } from "./tools.js";

export { describeMcpError } from "./mcp-tool-bridge-helpers.js";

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
    const isNameTaken = (name: string) => Boolean(this.tools.get(name));

    for (const tool of discovered) {
      const normalized = normalizeDiscoveredMcpTool(tool);
      if (!normalized || seenNames.has(normalized.name)) continue;
      seenNames.add(normalized.name);
      const existing = existingByName.get(normalized.name);
      const agentToolName = generateAgentToolName(
        row,
        normalized.name,
        existing,
        isNameTaken,
      );
      const policy = syncManagedMcpToolPolicy(
        this.sentinel.policies,
        row,
        normalized.name,
        normalized.defaultEffect,
        existing,
      );
      const toolRow: McpToolRow = {
        id: existing?.id ?? randomUUID(),
        serverId: row.id,
        name: normalized.name,
        agentToolName,
        description: normalized.description,
        inputSchema: JSON.stringify(normalized.inputSchema),
        annotations: normalized.annotations
          ? JSON.stringify(normalized.annotations)
          : null,
        readOnly: normalized.readOnly,
        defaultEffect: normalized.defaultEffect,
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
            toolName: normalized.name,
            agentToolName,
            description: normalized.description,
            inputSchema: normalized.inputSchema,
            readOnly: normalized.readOnly,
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
    const tool = findMcpToolRow(listMcpToolRows(this.db, serverId), toolRef);
    if (!tool) {
      throw new AppError(
        404,
        "MCP_TOOL_NOT_FOUND",
        `MCP tool ${toolRef} was not found`,
      );
    }
    const existingPolicy = resolveMcpToolPolicy(
      this.sentinel.policies,
      row.id,
      tool.name,
      tool.policyId,
    );
    const policy = existingPolicy
      ? this.sentinel.policies.update(existingPolicy.id, {
          effect,
          enabled: true,
        })
      : this.sentinel.policies.create({
          name: formatManagedMcpPolicyName(row.name, tool.name),
          effect,
          connector: policyConnectorFor(row.id),
          action: tool.name.toLowerCase(),
          description: MCP_MANAGED_POLICY_DESCRIPTION,
        });
    this.db
      .update(connectorMcpTools)
      .set({ policyId: policy.id, updatedAt: this.nowMs() })
      .where(eq(connectorMcpTools.id, tool.id))
      .run();
    return tool.id;
  }
}
