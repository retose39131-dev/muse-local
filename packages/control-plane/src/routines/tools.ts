import { z } from "zod";
import {
  MAX_ROUTINE_CRON_LENGTH,
  MAX_ROUTINE_FAILURE_THRESHOLD,
  MAX_ROUTINE_INSTRUCTION_LENGTH,
  MAX_ROUTINE_NAME_LENGTH,
  ROUTINE_SCHEDULE_TYPES,
  ROUTINE_TOOL_NAMES,
  runAtSchema,
  timezoneSchema,
  type RoutineCreateRequest,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { createRoutineInspectTools } from "./routine-inspect.js";
import type { RoutineService } from "./service.js";

const threadIdSchema = z.string().trim().min(1).max(200);

function routineAction(method: string, params: Record<string, unknown>): SentinelAction {
  return {
    kind: "tool",
    target: "routine",
    method,
    access: "write",
    params,
  };
}

export function createRoutineAgentTools(
  service: RoutineService,
  db?: MuseDatabase,
): AgentTool[] {
  const timezoneParam = timezoneSchema.nullable().optional();
  const createParams = z.object({
    name: z.string().trim().min(1).max(MAX_ROUTINE_NAME_LENGTH),
    scheduleType: z.enum(ROUTINE_SCHEDULE_TYPES).optional(),
    cronExpression: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ROUTINE_CRON_LENGTH)
      .optional(),
    runAt: runAtSchema.optional(),
    timezone: timezoneParam,
    instruction: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ROUTINE_INSTRUCTION_LENGTH),
    threadId: threadIdSchema.optional(),
    enabled: z.boolean().optional(),
    failureThreshold: z
      .number()
      .int()
      .min(1)
      .max(MAX_ROUTINE_FAILURE_THRESHOLD)
      .optional(),
  });
  const createReminderParams = z.object({
    name: z.string().trim().min(1).max(MAX_ROUTINE_NAME_LENGTH),
    runAt: runAtSchema,
    timezone: timezoneParam,
    instruction: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ROUTINE_INSTRUCTION_LENGTH),
    threadId: threadIdSchema.optional(),
    enabled: z.boolean().optional(),
  });
  const updateParams = z.object({
    routineId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(MAX_ROUTINE_NAME_LENGTH).optional(),
    scheduleType: z.enum(ROUTINE_SCHEDULE_TYPES).optional(),
    cronExpression: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ROUTINE_CRON_LENGTH)
      .optional(),
    runAt: runAtSchema.nullable().optional(),
    timezone: timezoneParam,
    instruction: z
      .string()
      .trim()
      .min(1)
      .max(MAX_ROUTINE_INSTRUCTION_LENGTH)
      .optional(),
    threadId: threadIdSchema.optional(),
    failureThreshold: z
      .number()
      .int()
      .min(1)
      .max(MAX_ROUTINE_FAILURE_THRESHOLD)
      .optional(),
  });
  const idParams = z.object({
    routineId: z.string().trim().min(1).max(200),
  });

  const createTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_create. " : ""}Create a scheduled Routine that triggers a background Run in a target Thread. Use a 5-field Cron expression evaluated in the Owner's IANA timezone, or provide a one-shot runAt timestamp (ISO 8601; timezone-less local datetimes such as 2026-03-16T08:30 are interpreted in the Owner timezone).`,
    paramsSchema: createParams,
    buildAction(params) {
      return routineAction("create", params);
    },
    async execute(params) {
      return {
        routine: service.create(params as unknown as RoutineCreateRequest),
      };
    },
  });

  const createReminderTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for create_reminder. " : ""}Create a one-shot Reminder that triggers a single background Run at an ISO 8601 runAt timestamp (timezone-less local datetimes such as 2026-03-16T08:30 are interpreted in the Owner timezone) and completes after firing.`,
    paramsSchema: createReminderParams,
    buildAction(params) {
      return routineAction("create", params);
    },
    async execute(params) {
      return {
        routine: service.create({
          ...(params as Record<string, unknown>),
          scheduleType: "once",
        } as unknown as RoutineCreateRequest),
      };
    },
  });

  const updateTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_update. " : ""}Update a Routine or one-shot Reminder: name, scheduleType, Cron expression, runAt timestamp, timezone, instruction, target Thread or failure threshold.`,
    paramsSchema: updateParams,
    buildAction(params) {
      return routineAction("update", params);
    },
    async execute(params) {
      const { routineId, ...patch } = params as Record<string, unknown>;
      return {
        routine: service.update(
          String(routineId),
          patch as unknown as RoutineUpdateRequest,
        ),
      };
    },
  });

  const listTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_list. " : ""}List all Routines with their schedule, status and next trigger time.`,
    paramsSchema: z.object({}),
    buildAction(params) {
      return {
        kind: "tool",
        target: "routine",
        method: "list",
        access: "read",
        params,
      };
    },
    async execute() {
      return { routines: service.list() };
    },
  });

  const deleteTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_delete. " : ""}Delete a Routine permanently.`,
    paramsSchema: idParams,
    buildAction(params) {
      return routineAction("delete", params);
    },
    async execute(params) {
      const routineId = String(params.routineId);
      service.delete(routineId);
      return { deleted: true, routineId };
    },
  });

  const enableTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_enable. " : ""}Enable or resume a paused Routine and schedule its next Run.`,
    paramsSchema: idParams,
    buildAction(params) {
      return routineAction("enable", params);
    },
    async execute(params) {
      return { routine: service.enable(String(params.routineId)) };
    },
  });

  const pauseTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_pause. " : ""}Pause an enabled Routine so it stops triggering scheduled Runs.`,
    paramsSchema: idParams,
    buildAction(params) {
      return routineAction("pause", params);
    },
    async execute(params) {
      return { routine: service.pause(String(params.routineId), "owner") };
    },
  });

  const runTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${alias ? "Alias for routine_run. " : ""}Trigger a Routine immediately for a one-off test Run in its target Thread without changing the schedule.`,
    paramsSchema: idParams,
    buildAction(params) {
      return routineAction("run", params);
    },
    async execute(params) {
      return service.runNow(String(params.routineId));
    },
  });

  return [
    createTool(ROUTINE_TOOL_NAMES.create),
    createReminderTool(ROUTINE_TOOL_NAMES.createReminder),
    createReminderTool("reminder_create", true),
    updateTool(ROUTINE_TOOL_NAMES.update),
    deleteTool(ROUTINE_TOOL_NAMES.delete),
    enableTool(ROUTINE_TOOL_NAMES.enable),
    pauseTool(ROUTINE_TOOL_NAMES.pause),
    listTool(ROUTINE_TOOL_NAMES.list),
    runTool(ROUTINE_TOOL_NAMES.run),
    createTool("create_routine", true),
    updateTool("update_routine", true),
    deleteTool("delete_routine", true),
    enableTool("enable_routine", true),
    enableTool("resume_routine", true),
    pauseTool("pause_routine", true),
    listTool("list_routines", true),
    runTool("run_routine", true),
    ...createRoutineInspectTools({ db, routines: service }),
  ];
}
