import { z } from "zod";
import { formatSentinelReason } from "@muse/shared";
import {
  ToolExecutionError,
  type AgentTool,
  type AgentToolContext,
} from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { EmailRedactionSummary } from "../sentinel/email-filter.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  GoogleApiError,
  type GmailMessageDetail,
  type GmailMessageSummary,
} from "./google-api.js";
import {
  ConnectorError,
  type GoogleWorkspaceConnectorService,
} from "./service.js";

export const GOOGLE_CONNECTOR_TOOL_NAMES = {
  gmailListMessages: "gmail_list_messages",
  gmailSearchMessages: "gmail_search_messages",
  gmailGetMessage: "gmail_get_message",
  gmailCreateDraft: "gmail_create_draft",
  gmailSendEmail: "gmail_send_email",
  gmailArchiveMessage: "gmail_archive_message",
  gmailStarMessage: "gmail_star_message",
  gmailDeleteMessage: "gmail_delete_message",
  calendarListEvents: "calendar_list_events",
  calendarGetFreeBusy: "calendar_get_freebusy",
  calendarCreateEvent: "calendar_create_event",
  calendarUpdateEvent: "calendar_update_event",
  calendarDeleteEvent: "calendar_delete_event",
} as const;

const messageIdSchema = z.string().trim().min(1, "Message id is required").max(500);
const eventIdSchema = z.string().trim().min(1, "Event id is required").max(500);
const recipientSchema = z.string().trim().min(1, "Recipient is required").max(2_000);
const isoDateTimeSchema = z
  .string()
  .trim()
  .min(1, "Date-time is required")
  .max(100)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Must be a valid ISO-8601 date-time",
  });

const gmailMessagePayloadSchema = z.object({
  to: recipientSchema,
  subject: z.string().trim().min(1, "Subject is required").max(1_000),
  body: z.string().max(100_000),
  cc: z.string().trim().max(2_000).optional(),
  bcc: z.string().trim().max(2_000).optional(),
});

const listMessagesSchema = z.object({
  maxResults: z.number().int().min(1).max(50).optional().default(10),
});

const searchMessagesSchema = z.object({
  query: z.string().trim().min(1, "Search query is required").max(1_000),
  maxResults: z.number().int().min(1).max(50).optional().default(10),
});

const getMessageSchema = z.object({ messageId: messageIdSchema });

const archiveMessageSchema = z.object({ messageId: messageIdSchema });

const starMessageSchema = z.object({
  messageId: messageIdSchema,
  starred: z.boolean().optional().default(true),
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

function gmailAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "connector",
    target: "gmail",
    method,
    params,
    access,
  };
}

function calendarAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "connector",
    target: "calendar",
    method,
    params,
    access,
  };
}

async function executeConnector<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ConnectorError) {
      throw new ToolExecutionError(`${error.code}: ${error.message}`);
    }
    if (error instanceof GoogleApiError) {
      throw new ToolExecutionError(`GOOGLE_API_ERROR: ${error.message}`, error.details);
    }
    if (error instanceof AppError) {
      throw new ToolExecutionError(`${error.code}: ${error.message}`);
    }
    throw error instanceof Error
      ? new ToolExecutionError(error.message)
      : new ToolExecutionError(String(error));
  }
}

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

function emailPayload(params: Record<string, unknown>) {
  return {
    to: String(params.to),
    subject: String(params.subject),
    body: String(params.body),
    ...(typeof params.cc === "string" && params.cc.trim()
      ? { cc: params.cc }
      : {}),
    ...(typeof params.bcc === "string" && params.bcc.trim()
      ? { bcc: params.bcc }
      : {}),
  };
}

export interface GoogleConnectorToolsOptions {
  sentinel?: SentinelService;
}

function aggregateRedactions(
  redactions: Array<EmailRedactionSummary | undefined>,
): EmailRedactionSummary | null {
  const present = redactions.filter(
    (item): item is EmailRedactionSummary => Boolean(item && item.total > 0),
  );
  if (present.length === 0) return null;
  const otpCodes = present.reduce((sum, item) => sum + item.otpCodes, 0);
  const resetLinks = present.reduce((sum, item) => sum + item.resetLinks, 0);
  const magicLinks = present.reduce((sum, item) => sum + item.magicLinks, 0);
  const categories = [
    ...new Set(present.flatMap((item) => item.categories)),
  ];
  return {
    otpCodes,
    resetLinks,
    magicLinks,
    total: otpCodes + resetLinks + magicLinks,
    categories,
    notice: present[0]!.notice,
  };
}

function auditEmailRedactions(input: {
  sentinel?: SentinelService;
  action: SentinelAction;
  toolName: string;
  context: AgentToolContext;
  redactions: EmailRedactionSummary | null;
}): void {
  if (!input.sentinel || !input.redactions) return;
  const categories = input.redactions.categories.join(",");
  input.sentinel.audit.append(
    input.action,
    {
      effect: "allow",
      source: "default",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("email_sensitive_content_redacted", {
        categories,
      }),
      reasonCode: "email_sensitive_content_redacted",
      reasonParams: { categories },
    },
    {
      threadId: input.context.threadId,
      runId: input.context.runId,
      toolCallId: input.context.toolCallId,
      toolName: input.toolName,
      approvalId: null,
    },
  );
}

export function createGoogleConnectorTools(
  connectors: GoogleWorkspaceConnectorService,
  options: GoogleConnectorToolsOptions = {},
): AgentTool[] {
  const contextSignal = (context: AgentToolContext) => context.signal;

  return [
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
      description:
        "List recent messages from the connected Gmail account with sender, subject and snippet metadata.",
      paramsSchema: listMessagesSchema,
      buildAction(params) {
        return gmailAction("list_messages", "read", params);
      },
      async execute(params, context) {
        const messages = await executeConnector(() =>
          connectors.listGmailMessages(
            { maxResults: Number(params.maxResults ?? 10) },
            contextSignal(context),
          ),
        );
        auditEmailRedactions({
          sentinel: options.sentinel,
          action: gmailAction("list_messages", "read", params),
          toolName: GOOGLE_CONNECTOR_TOOL_NAMES.gmailListMessages,
          context,
          redactions: aggregateRedactions(messages.map((item) => item.redactions)),
        });
        return messages;
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailSearchMessages,
      description:
        "Search Gmail messages using Gmail query syntax (for example from:alice subject:invoice).",
      paramsSchema: searchMessagesSchema,
      buildAction(params) {
        return gmailAction("search_messages", "read", params);
      },
      async execute(params, context) {
        const messages = await executeConnector(() =>
          connectors.listGmailMessages(
            {
              query: String(params.query),
              maxResults: Number(params.maxResults ?? 10),
            },
            contextSignal(context),
          ),
        );
        auditEmailRedactions({
          sentinel: options.sentinel,
          action: gmailAction("search_messages", "read", params),
          toolName: GOOGLE_CONNECTOR_TOOL_NAMES.gmailSearchMessages,
          context,
          redactions: aggregateRedactions(messages.map((item) => item.redactions)),
        });
        return messages;
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailGetMessage,
      description:
        "Read the full headers and plain-text body of a specific Gmail message.",
      paramsSchema: getMessageSchema,
      buildAction(params) {
        return gmailAction("get_message", "read", params);
      },
      async execute(params, context) {
        const message = await executeConnector(() =>
          connectors.getGmailMessage(
            String(params.messageId),
            contextSignal(context),
          ),
        );
        auditEmailRedactions({
          sentinel: options.sentinel,
          action: gmailAction("get_message", "read", params),
          toolName: GOOGLE_CONNECTOR_TOOL_NAMES.gmailGetMessage,
          context,
          redactions: aggregateRedactions([message.redactions]),
        });
        return message;
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailCreateDraft,
      description:
        "Create a draft email in Gmail without sending it.",
      paramsSchema: gmailMessagePayloadSchema,
      buildAction(params) {
        return gmailAction("create_draft", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.createGmailDraft(
            emailPayload(params),
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailSendEmail,
      description:
        "Send an email through the connected Gmail account. Requires Sentinel approval by default.",
      paramsSchema: gmailMessagePayloadSchema,
      buildAction(params) {
        return gmailAction("send_email", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.sendGmailMessage(
            emailPayload(params),
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailArchiveMessage,
      description:
        "Archive a Gmail message by removing it from the INBOX label.",
      paramsSchema: archiveMessageSchema,
      buildAction(params) {
        return gmailAction("archive_message", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.archiveGmailMessage(
            String(params.messageId),
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailStarMessage,
      description:
        "Star or unstar a Gmail message by toggling the STARRED label.",
      paramsSchema: starMessageSchema,
      buildAction(params) {
        return gmailAction("star_message", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.starGmailMessage(
            String(params.messageId),
            params.starred !== false,
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.gmailDeleteMessage,
      description:
        "Delete a Gmail message. Requires Sentinel approval by default.",
      paramsSchema: archiveMessageSchema,
      buildAction(params) {
        return gmailAction("delete_message", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.deleteGmailMessage(
            String(params.messageId),
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarListEvents,
      description:
        "List events from the Owner's primary Google Calendar, optionally filtered by time range or search query.",
      paramsSchema: listEventsSchema,
      buildAction(params) {
        return calendarAction("list_events", "read", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.listCalendarEvents(
            {
              ...(typeof params.timeMin === "string"
                ? { timeMin: params.timeMin }
                : {}),
              ...(typeof params.timeMax === "string"
                ? { timeMax: params.timeMax }
                : {}),
              ...(typeof params.query === "string"
                ? { query: params.query }
                : {}),
              maxResults: Number(params.maxResults ?? 20),
            },
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarGetFreeBusy,
      description:
        "Query busy time ranges on the Owner's Google Calendar between two ISO timestamps.",
      paramsSchema: freeBusySchema,
      buildAction(params) {
        return calendarAction("get_freebusy", "read", params);
      },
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
      description:
        "Create a Google Calendar event. Requires Sentinel approval by default.",
      paramsSchema: createEventSchema,
      buildAction(params) {
        return calendarAction("create_event", "write", params);
      },
      async execute(params, context) {
        const body = calendarEventBody(params, "create");
        return executeConnector(() =>
          connectors.createCalendarEvent(body, contextSignal(context)),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarUpdateEvent,
      description:
        "Update an existing Google Calendar event's title, time, description, location or attendees. Requires Sentinel approval by default.",
      paramsSchema: updateEventSchema,
      buildAction(params) {
        return calendarAction("update_event", "write", params);
      },
      async execute(params, context) {
        const body = calendarEventBody(params, "update");
        return executeConnector(() =>
          connectors.updateCalendarEvent(
            String(params.eventId),
            body,
            contextSignal(context),
          ),
        );
      },
    },
    {
      name: GOOGLE_CONNECTOR_TOOL_NAMES.calendarDeleteEvent,
      description:
        "Cancel or delete a Google Calendar event. Requires Sentinel approval by default.",
      paramsSchema: deleteEventSchema,
      buildAction(params) {
        return calendarAction("delete_event", "write", params);
      },
      async execute(params, context) {
        return executeConnector(() =>
          connectors.deleteCalendarEvent(
            String(params.eventId),
            contextSignal(context),
          ),
        );
      },
    },
  ];
}
