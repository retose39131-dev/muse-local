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

export function createEventHookAgentTools(
  service: EventHookService,
): AgentTool[] {
  const createTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for event_hook_create. " : ""}Create a stateful Event Hook that monitors an HTTP/JSON API, RSS/Atom feed, or web page on a Cron schedule with automatic baseline seeding and cursor deduplication so it only notifies or starts a Run when new items or changes appear. Outbound fetches are governed by Sentinel policy tool.hooks.`,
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
    description: `${alias ? "Alias for event_hook_list. " : ""}List all configured Event Hooks with their baseline status, seen cursor count, schedule, and latest check status.`,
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
    description: `${alias ? "Alias for event_hook_update. " : ""}Update an Event Hook's URL, schedule, extraction fields, actionMode, instruction, or reset its baseline.`,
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
    description: `${alias ? "Alias for event_hook_enable. " : ""}Enable or resume a paused Event Hook.`,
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
      const hookId =
        typeof params.hookId === "string" && params.hookId.trim()
          ? params.hookId.trim()
          : typeof params.eventHookId === "string"
            ? params.eventHookId.trim()
            : "";
      try {
        return service.buildHttpActionById(hookId);
      } catch {
        return hookManageAction("check", params, "read");
      }
    },
    async execute(params, context) {
      const hookId =
        typeof params.hookId === "string" && params.hookId.trim()
          ? params.hookId.trim()
          : typeof params.eventHookId === "string"
            ? params.eventHookId.trim()
            : "";
      if (!hookId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: hookId is required");
      }
      const approvedTarget =
        typeof params.url === "string" && params.url.trim()
          ? (() => {
              try {
                const u = new URL(params.url);
                return {
                  target: u.hostname,
                  method:
                    typeof params.method === "string" ? params.method : "GET",
                  path: `${u.pathname}${u.search}`,
                };
              } catch {
                return undefined;
              }
            })()
          : undefined;
      return service.checkNow(hookId, {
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
    listTool(EVENT_HOOK_TOOL_NAMES.list),
    listTool("list_event_hooks", true),
    updateTool(EVENT_HOOK_TOOL_NAMES.update),
    updateTool("update_event_hook", true),
    deleteTool(EVENT_HOOK_TOOL_NAMES.delete),
    deleteTool("delete_event_hook", true),
    enableTool(EVENT_HOOK_TOOL_NAMES.enable),
    enableTool("enable_event_hook", true),
    enableTool("resume_event_hook", true),
    pauseTool(EVENT_HOOK_TOOL_NAMES.pause),
    pauseTool("pause_event_hook", true),
    checkTool(EVENT_HOOK_TOOL_NAMES.check),
    checkTool("event_hook_run", true),
    checkTool("run_event_hook", true),
  ];
}
