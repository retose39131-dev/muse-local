import { z } from "zod";
import {
  EVENT_HOOK_TOOL_NAMES,
  eventHookCreateRequestSchema,
  eventHookUpdateRequestSchema,
  type EventHookCreateRequest,
  type EventHookUpdateRequest,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { EventHookService } from "./service.js";

function hookManageAction(
  method: string,
  params: Record<string, unknown>,
  access: "read" | "write" = "write",
): SentinelAction {
  return {
    kind: "tool",
    target: "event_hook",
    method,
    access,
    params,
  };
}

const idSchema = z.object({
  hookId: z.string().trim().min(1).max(200),
});

const updateToolSchema = eventHookUpdateRequestSchema.and(idSchema);

function extractHookId(params: Record<string, unknown>): string {
  if (typeof params.hookId === "string" && params.hookId.trim()) {
    return params.hookId.trim();
  }
  if (typeof params.eventHookId === "string" && params.eventHookId.trim()) {
    return params.eventHookId.trim();
  }
  return "";
}

function extractApprovedTarget(
  params: Record<string, unknown>,
): Pick<SentinelAction, "target" | "method" | "path"> | undefined {
  if (typeof params.url !== "string" || !params.url.trim()) return undefined;
  try {
    const parsed = new URL(params.url);
    return {
      target: parsed.hostname,
      method: typeof params.method === "string" ? params.method : "GET",
      path: `${parsed.pathname}${parsed.search}`,
    };
  } catch {
    return undefined;
  }
}

export function createEventHookAgentTools(
  service: EventHookService,
): AgentTool[] {
  const createTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_create. " : ""}Create a stateful Event Hook (kind: 'http' for HTTP/JSON/RSS/web polling or kind: 'script' for Sandbox script monitoring with isolated state) on a Cron schedule. Supports disableAfterRun for one-shot triggers. Outbound requests are governed by Sentinel policy tool.hooks.`,
    paramsSchema: eventHookCreateRequestSchema,
    buildAction(params) {
      return hookManageAction("create", params);
    },
    async execute(params) {
      return {
        hook: service.create(params as unknown as EventHookCreateRequest),
      };
    },
  });

  const listTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_list. " : ""}List all configured Event Hooks with their kind, baseline status, seen cursor count, backoff status, schedule, and latest check status.`,
    paramsSchema: z.object({}),
    buildAction(params) {
      return hookManageAction("list", params, "read");
    },
    async execute() {
      return { hooks: service.list() };
    },
  });

  const updateTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_update. " : ""}Update an Event Hook's URL, scriptPath, scriptCommand, schedule, extraction fields, actionMode, disableAfterRun, instruction, or reset its baseline.`,
    paramsSchema: updateToolSchema,
    buildAction(params) {
      return hookManageAction("update", params);
    },
    async execute(params) {
      const { hookId, ...patch } = params as Record<string, unknown>;
      return {
        hook: service.update(
          String(hookId),
          patch as unknown as EventHookUpdateRequest,
        ),
      };
    },
  });

  const deleteTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_delete. " : ""}Delete an Event Hook permanently.`,
    paramsSchema: idSchema,
    buildAction(params) {
      return hookManageAction("delete", params);
    },
    async execute(params) {
      const hookId = String(params.hookId);
      service.delete(hookId);
      return { deleted: true, hookId };
    },
  });

  const enableTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_enable. " : ""}Enable or resume a paused/completed Event Hook and clear backoff.`,
    paramsSchema: idSchema,
    buildAction(params) {
      return hookManageAction("enable", params);
    },
    async execute(params) {
      return { hook: service.enable(String(params.hookId)) };
    },
  });

  const pauseTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_pause. " : ""}Pause an Event Hook so scheduled checks stop until re-enabled.`,
    paramsSchema: idSchema,
    buildAction(params) {
      return hookManageAction("pause", params);
    },
    async execute(params) {
      return { hook: service.pause(String(params.hookId), "owner") };
    },
  });

  const checkTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_check. " : ""}Run an immediate Sentinel-governed (tool.hooks) check on an Event Hook to seed its baseline or detect new items right now.`,
    paramsSchema: idSchema,
    buildAction(params) {
      const hookId = extractHookId(params);
      try {
        return service.buildActionById(hookId);
      } catch {
        return hookManageAction("check", params, "read");
      }
    },
    async execute(params, context) {
      const hookId = extractHookId(params);
      if (!hookId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: hookId is required");
      }
      const approvedTarget = extractApprovedTarget(params);
      return service.checkNow(hookId, {
        preApproved: true,
        ...(approvedTarget ? { approvedAction: approvedTarget } : {}),
        runId: context.runId,
        threadId: context.threadId,
        signal: context.signal,
      });
    },
  });

  const dryRunTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_dry_run. " : ""}Execute a side-effect-free dry run of an HTTP or Scripted Event Hook to preview detected items, decision, stdout/stderr, and state changes without mutating live state, cursor history, or dispatching Runs/notifications.`,
    paramsSchema: idSchema,
    buildAction(params) {
      const hookId = extractHookId(params);
      try {
        return service.buildActionById(hookId);
      } catch {
        return hookManageAction("dry_run", params, "read");
      }
    },
    async execute(params, context) {
      const hookId = extractHookId(params);
      if (!hookId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: hookId is required");
      }
      const approvedTarget = extractApprovedTarget(params);
      return service.dryRun(hookId, {
        preApproved: true,
        ...(approvedTarget ? { approvedAction: approvedTarget } : {}),
        runId: context.runId,
        threadId: context.threadId,
        signal: context.signal,
      });
    },
  });

  return [
    createTool(EVENT_HOOK_TOOL_NAMES.create),
    createTool("create_event_hook", true),
    createTool("hooks_add", true),
    listTool(EVENT_HOOK_TOOL_NAMES.list),
    listTool("list_event_hooks", true),
    listTool("hooks_list", true),
    updateTool(EVENT_HOOK_TOOL_NAMES.update),
    updateTool("update_event_hook", true),
    updateTool("hooks_update", true),
    deleteTool(EVENT_HOOK_TOOL_NAMES.delete),
    deleteTool("delete_event_hook", true),
    deleteTool("hooks_remove", true),
    enableTool(EVENT_HOOK_TOOL_NAMES.enable),
    enableTool("enable_event_hook", true),
    enableTool("resume_event_hook", true),
    enableTool("hooks_enable", true),
    pauseTool(EVENT_HOOK_TOOL_NAMES.pause),
    pauseTool("pause_event_hook", true),
    pauseTool("hooks_pause", true),
    checkTool(EVENT_HOOK_TOOL_NAMES.check),
    checkTool("event_hook_run", true),
    checkTool("run_event_hook", true),
    dryRunTool(EVENT_HOOK_TOOL_NAMES.dryRun),
    dryRunTool("hooks_dry_run", true),
  ];
}
