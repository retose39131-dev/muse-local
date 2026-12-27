import { z } from "zod";
import {
  ToolExecutionError,
  type AgentTool,
  type AgentToolContext,
} from "../agent/tools.js";
import { aggregateEmailRedactions } from "../sentinel/email-filter.js";
import type { GoogleWorkspaceConnectorService } from "./service.js";
import {
  GOOGLE_CONNECTOR_TOOL_NAMES,
  auditEmailRedactions,
  calendarAction,
  executeConnector,
  recipientSchema,
  type GoogleConnectorToolsOptions,
} from "./google-tool-shared.js";

const eventIdSchema = z.string().trim().min(1, "Event id is required").max(500);
const isoDateTimeSchema = z
  .string()
  .trim()
  .min(1, "Date-time is required")
  .max(100)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Must be a valid ISO-8601 date-time",
  });

const listEventsSchema = z
  .object({
    timeMin: isoDateTimeSchema.optional(),
    timeMax: isoDateTimeSchema.optional(),
    query: z.string().trim().max(1_000).optional(),
    maxResults: z.number().int().min(1).max(100).optional().default(20),
  })
  .refine(
    (value) =>
      !value.timeMin ||
      !value.timeMax ||
      Date.parse(value.timeMax) > Date.parse(value.timeMin),
    { message: "timeMax must be after timeMin", path: ["timeMax"] },
  );

const freeBusySchema = z
  .object({
    timeMin: isoDateTimeSchema,
    timeMax: isoDateTimeSchema,
    calendarId: z.string().trim().min(1).max(500).optional().default("primary"),
  })
  .refine((value) => Date.parse(value.timeMax) > Date.parse(value.timeMin), {
    message: "timeMax must be after timeMin",
    path: ["timeMax"],
  });

const attendeesSchema = z.array(recipientSchema).max(50).optional();

const createEventSchema = z
  .object({
    summary: z.string().trim().min(1, "Event title is required").max(1_000),
    start: isoDateTimeSchema,
    end: isoDateTimeSchema,
    description: z.string().max(20_000).optional(),
    location: z.string().max(1_000).optional(),
    attendees: attendeesSchema,
    timeZone: z.string().trim().min(1).max(100).optional(),
  })
  .refine((value) => Date.parse(value.end) > Date.parse(value.start), {
    message: "end must be after start",
    path: ["end"],
  });

const updateEventSchema = z
  .object({
    eventId: eventIdSchema,
    summary: z.string().trim().min(1).max(1_000).optional(),
    start: isoDateTimeSchema.optional(),
    end: isoDateTimeSchema.optional(),
    description: z.string().max(20_000).optional(),
    location: z.string().max(1_000).optional(),
    attendees: attendeesSchema,
    timeZone: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (value) =>
      value.summary !== undefined ||
      value.start !== undefined ||
      value.end !== undefined ||
      value.description !== undefined ||
      value.location !== undefined ||
      value.attendees !== undefined,
    { message: "At least one event field must be updated" },
  )
  .refine(
    (value) =>
      !value.start ||
      !value.end ||
      Date.parse(value.end) > Date.parse(value.start),
    { message: "end must be after start", path: ["end"] },
  );

const deleteEventSchema = z.object({ eventId: eventIdSchema });

function calendarEventBody(
  params: Record<string, unknown>,
  mode: "create" | "update",
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (typeof params.summary === "string") body.summary = params.summary;
  if (typeof params.description === "string") {
    body.description = params.description;
  }
  if (typeof params.location === "string") body.location = params.location;
  const timeZone =
    typeof params.timeZone === "string" && params.timeZone.trim()
      ? params.timeZone.trim()
      : undefined;
  if (typeof params.start === "string") {
    body.start = { dateTime: params.start, ...(timeZone ? { timeZone } : {}) };
  }
  if (typeof params.end === "string") {
    body.end = { dateTime: params.end, ...(timeZone ? { timeZone } : {}) };
  }
  if (Array.isArray(params.attendees)) {
    body.attendees = params.attendees
      .filter((value): value is string => typeof value === "string")
      .map((email) => ({ email }));
  }
  if (mode === "create") {
    if (!body.start || !body.end) {
      throw new ToolExecutionError("Calendar events require start and end times");
    }
  }
  return body;
}

export function createCalendarConnectorTools(
  connectors: GoogleWorkspaceConnectorService,
  options: GoogleConnectorToolsOptions = {},
): AgentTool[] {
  const contextSignal = (context: AgentToolContext) => context.signal;

  return [
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
      description:
        "List events from the Owner's primary Google Calendar, optionally filtered by time range or search query.",
      paramsSchema: listEventsSchema,
      buildAction(params) {
        return calendarAction("list_events", "read", params);
      },
      async execute(params, context) {
        const events = await executeConnector(() =>
          connectors.listCalendarEvents(
            {
              ...(typeof params.timeMin === "string" ? { timeMin: params.timeMin } : {}),
              ...(typeof params.timeMax === "string" ? { timeMax: params.timeMax } : {}),
              ...(typeof params.query === "string" ? { query: params.query } : {}),
              maxResults: Number(params.maxResults ?? 20),
            },
            contextSignal(context),
          ),
        );
        auditEmailRedactions({
          sentinel: options.sentinel,
          action: calendarAction("list_events", "read", params),
          toolName: GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
          context,
          redactions: aggregateEmailRedactions(events.map((item) => item.redactions)),
        });
        return events;
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarGetFreeBusy,
      description: "Query busy time ranges on the Owner's Google Calendar between two ISO timestamps.",
      paramsSchema: freeBusySchema,
      buildAction: (params) => calendarAction("get_freebusy", "read", params),
      async execute(params, context) {
        return executeConnector(() =>
          connectors.getCalendarFreeBusy(
            {
              timeMin: String(params.timeMin),
              timeMax: String(params.timeMax),
              calendarId: String(params.calendarId ?? "primary"),
            },
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarCreateEvent,
      description: "Create a Google Calendar event. Requires Sentinel approval by default.",
      paramsSchema: createEventSchema,
      buildAction: (params) => calendarAction("create_event", "write", params),
      async execute(params, context) {
        const body = calendarEventBody(params, "create");
        return executeConnector(() => connectors.createCalendarEvent(body, contextSignal(context)));
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarUpdateEvent,
      description: "Update an existing Google Calendar event's title, time, description, location or attendees. Requires Sentinel approval by default.",
      paramsSchema: updateEventSchema,
      buildAction: (params) => calendarAction("update_event", "write", params),
      async execute(params, context) {
        const body = calendarEventBody(params, "update");
        return executeConnector(() =>
          connectors.updateCalendarEvent(String(params.eventId), body, contextSignal(context)),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarDeleteEvent,
      description: "Cancel or delete a Google Calendar event. Requires Sentinel approval by default.",
      paramsSchema: deleteEventSchema,
      buildAction: (params) => calendarAction("delete_event", "write", params),
      async execute(params, context) {
        return executeConnector(() =>
          connectors.deleteCalendarEvent(String(params.eventId), contextSignal(context)),
        );
      },
    },
  ];
}
