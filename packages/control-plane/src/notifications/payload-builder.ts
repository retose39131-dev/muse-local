import type {
  ApprovalDto,
  NotificationEventType,
  NotificationPayloadDto,
  RunKind,
} from "@muse/shared";

export {
  isChannel,
  isDeliveryStatus,
  isNotificationEvent,
  parseHeaderNames,
  toLogDto,
  toSettingsDto,
  toSubscriptionDto,
  toWebhookDto,
  type LogRow,
  type SettingsRow,
  type SubscriptionRow,
  type WebhookRow,
} from "./notification-mappers.js";

export interface NotificationDispatchInput {
  event: NotificationEventType | "test";
  title: string;
  body: string;
  deepLink?: string;
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
  actionKind?: string | null;
  target?: string | null;
  method?: string | null;
}

export function buildThreadDeepLink(input: {
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
}): string {
  const threadId = input.threadId?.trim() || "main";
  const params = new URLSearchParams();
  if (input.runId) params.set("run", input.runId);
  if (input.approvalId) params.set("approval", input.approvalId);
  const query = params.toString();
  return `/threads/${encodeURIComponent(threadId)}${query ? `?${query}` : ""}`;
}

export function buildApprovalDeepLink(
  approval: Pick<ApprovalDto, "id" | "threadId" | "runId">,
): string {
  if (approval.threadId) {
    return buildThreadDeepLink({
      threadId: approval.threadId,
      runId: approval.runId,
      approvalId: approval.id,
    });
  }
  return `/sentinel?approval=${encodeURIComponent(approval.id)}`;
}

export function interpolateTemplate(
  template: string,
  payload: NotificationPayloadDto,
): string {
  const values: Record<string, string> = {
    event: payload.event,
    title: payload.title,
    body: payload.body,
    deepLink: payload.deepLink,
    url: payload.deepLink,
    threadId: payload.threadId ?? "",
    runId: payload.runId ?? "",
    approvalId: payload.approvalId ?? "",
    createdAt: payload.createdAt,
  };
  return template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      return values[key] ?? "";
    }
    return match;
  });
}

export function webhookCompatibleBody(
  payload: NotificationPayloadDto,
): Record<string, unknown> {
  return {
    ...payload,
    // Compatibility aliases for Bark, ntfy and other generic receivers.
    message: payload.body,
    text: payload.body,
    url: payload.deepLink,
    click: payload.deepLink,
    data: payload,
  };
}

export function defaultWebhookBody(
  payload: NotificationPayloadDto,
  template: string | null,
): string {
  if (template && template.trim().length > 0) {
    return interpolateTemplate(template, payload);
  }
  return JSON.stringify(webhookCompatibleBody(payload));
}

export function buildNotificationPayload(
  input: NotificationDispatchInput,
  now: Date,
): NotificationPayloadDto {
  const threadId = input.threadId ?? null;
  const runId = input.runId ?? null;
  const approvalId = input.approvalId ?? null;
  const deepLink =
    input.deepLink ??
    (approvalId && !threadId
      ? `/sentinel?approval=${encodeURIComponent(approvalId)}`
      : buildThreadDeepLink({ threadId, runId, approvalId }));
  return {
    event: input.event,
    title: input.title,
    body: input.body,
    deepLink,
    threadId,
    runId,
    approvalId,
    createdAt: now.toISOString(),
  };
}

export function buildApprovalCreatedDispatch(
  approval: ApprovalDto,
): NotificationDispatchInput {
  const body = `${approval.actionKind} ${approval.target} ${approval.method} is waiting for your decision.`;
  return {
    event: "approval_created",
    title: "Approval needed",
    body,
    deepLink: buildApprovalDeepLink(approval),
    threadId: approval.threadId,
    runId: approval.runId,
    approvalId: approval.id,
    actionKind: approval.actionKind,
    target: approval.target,
    method: approval.method,
  };
}

export function buildWaitingTakeoverDispatch(input: {
  runId: string;
  threadId: string;
}): NotificationDispatchInput {
  return {
    event: "waiting_takeover",
    title: "Takeover requested",
    body: "Muse needs your help in the Live Browser to finish this Run.",
    deepLink: buildThreadDeepLink({
      threadId: input.threadId,
      runId: input.runId,
    }),
    threadId: input.threadId,
    runId: input.runId,
    approvalId: null,
  };
}

export function buildBudgetExceededDispatch(input: {
  runId: string;
  threadId: string;
  message: string;
}): NotificationDispatchInput {
  return {
    event: "budget_exceeded",
    title: "Budget limit reached",
    body: input.message,
    deepLink: buildThreadDeepLink({
      threadId: input.threadId,
      runId: input.runId,
    }),
    threadId: input.threadId,
    runId: input.runId,
    approvalId: null,
  };
}

export function buildRunCompletedDispatch(input: {
  runId: string | null;
  threadId: string;
  summary?: string | null;
  routineId?: string | null;
  routineName?: string | null;
  runKind?: RunKind;
}): NotificationDispatchInput {
  const summary = input.summary?.trim();
  const hasSummary = Boolean(summary && summary.length > 0);
  if (input.routineId) {
    const routineLabel = input.routineName?.trim() || input.routineId;
    return {
      event: "run_completed",
      title: "Routine completed",
      body: hasSummary
        ? `Routine “${routineLabel}” finished: ${summary!.slice(0, 220)}`
        : `Routine “${routineLabel}” finished.`,
      deepLink: buildThreadDeepLink({
        threadId: input.threadId,
        runId: input.runId,
      }),
      threadId: input.threadId,
      runId: input.runId,
      approvalId: null,
    };
  }
  const title =
    input.runKind === "heartbeat" ? "Heartbeat completed"
      : input.runKind === "event_hook" ? input.routineName?.trim() || "Event Hook triggered"
        : "Run completed";
  return {
    event: "run_completed",
    title,
    body: hasSummary ? summary!.slice(0, 240) : "Muse finished the background Run.",
    deepLink: buildThreadDeepLink({ threadId: input.threadId, runId: input.runId }),
    threadId: input.threadId,
    runId: input.runId,
    approvalId: null,
  };
}

export function buildRoutinePausedDispatch(input: {
  routineId: string;
  routineName: string;
  threadId: string;
  reason: string;
  message: string;
  sourceKind?: "routine" | "event_hook";
}): NotificationDispatchInput {
  const isHook = input.sourceKind === "event_hook";
  return {
    event: "routine_paused",
    title: isHook ? "Event Hook paused" : "Routine paused",
    body: `${isHook ? "Event Hook" : "Routine"} “${input.routineName}” was paused (${input.reason}): ${input.message}`.slice(0, 480),
    deepLink: isHook ? "/routines" : `/routines?routine=${encodeURIComponent(input.routineId)}`,
    threadId: input.threadId,
    runId: null,
    approvalId: null,
  };
}
