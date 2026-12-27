import { z } from "zod";
import { formatSentinelReason } from "@muse/shared";
import {
  ToolExecutionError,
  type AgentToolContext,
} from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { EmailRedactionSummary } from "../sentinel/email-filter.js";
import type { SentinelService } from "../sentinel/service.js";
import { GoogleApiError } from "./google-api.js";
import { ConnectorError } from "./service.js";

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

export const recipientSchema = z.string().trim().min(1, "Recipient is required").max(2_000);

export function gmailAction(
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

export function calendarAction(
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

export async function executeConnector<T>(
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

export interface GoogleConnectorToolsOptions {
  sentinel?: SentinelService;
}

export function auditEmailRedactions(input: {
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
