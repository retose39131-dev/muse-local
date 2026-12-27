import { z } from "zod";
import type { AgentTool, AgentToolContext } from "../agent/tools.js";
import { aggregateEmailRedactions } from "../sentinel/email-filter.js";
import type { GoogleWorkspaceConnectorService } from "./service.js";
import {
  GOOGLE_CONNECTOR_TOOL_NAMES,
  auditEmailRedactions,
  executeConnector,
  gmailAction,
  recipientSchema,
  type GoogleConnectorToolsOptions,
} from "./google-tool-shared.js";

const messageIdSchema = z.string().trim().min(1, "Message id is required").max(500);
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

export function createGmailConnectorTools(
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
          redactions: aggregateEmailRedactions(messages.map((item) => item.redactions)),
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
          redactions: aggregateEmailRedactions(messages.map((item) => item.redactions)),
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
          redactions: aggregateEmailRedactions([message.redactions]),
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
  ];
}
