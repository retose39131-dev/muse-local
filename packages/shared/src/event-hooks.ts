import type {
  EventHookActionMode,
  EventHookBaselineStatus,
  EventHookDryRunDecision,
  EventHookEventKind,
  EventHookExtractMode,
  EventHookKind,
  EventHookMethod,
  EventHookPauseReason,
  EventHookScriptCommand,
  EventHookStatus,
} from "./event-hooks-schemas.js";

export * from "./event-hooks-schemas.js";

export interface EventHookDetectedItem {
  id: string;
  title: string | null;
  url: string | null;
  summary: string | null;
  publishedAt?: string | null;
}

export interface EventHookDto {
  id: string;
  name: string;
  kind: EventHookKind;
  url: string;
  scriptPath: string | null;
  scriptCommand: EventHookScriptCommand | null;
  method: EventHookMethod;
  headerNames: string[];
  body: string | null;
  cronExpression: string;
  timezone: string | null;
  extractMode: EventHookExtractMode;
  itemsPath: string | null;
  idField: string | null;
  titleField: string | null;
  urlField: string | null;
  urlTemplate: string | null;
  summaryField: string | null;
  regexMatch: string | null;
  actionMode: EventHookActionMode;
  instruction: string;
  threadId: string;
  seedOnFirstRun: boolean;
  disableAfterRun: boolean;
  baselineStatus: EventHookBaselineStatus;
  seenCount: number;
  lastDigest: string | null;
  lastSnapshot: unknown;
  enabled: boolean;
  consecutiveFailures: number;
  failureThreshold: number;
  pausedReason: EventHookPauseReason | null;
  backoffUntil: string | null;
  pendingApprovalId: string | null;
  triggerCount: number;
  lastCheckedAt: string | null;
  lastTriggeredAt: string | null;
  lastRunId: string | null;
  lastStatus: EventHookStatus | null;
  lastError: string | null;
  nextCheckAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventHookEventDto {
  id: number;
  hookId: string;
  kind: EventHookEventKind;
  newItemCount: number;
  items: EventHookDetectedItem[];
  runId: string | null;
  summary: string | null;
  createdAt: string;
}

export interface EventHookCheckResponse {
  hook: EventHookDto;
  outcome: EventHookStatus;
  baselineCount: number;
  newItems: EventHookDetectedItem[];
  runId: string | null;
  approvalId: string | null;
  error: string | null;
}

export interface EventHookDryRunResponse {
  hook: EventHookDto;
  dryRun: true;
  decision: EventHookDryRunDecision;
  outcome: EventHookStatus;
  baselineCount: number;
  items: EventHookDetectedItem[];
  newItems: EventHookDetectedItem[];
  summary: string | null;
  stdout?: string | null;
  stderr?: string | null;
  statePreview?: unknown;
  error: string | null;
}

export interface EventHookListResponse {
  hooks: EventHookDto[];
}

export interface EventHookResponse {
  hook: EventHookDto;
}

export interface EventHookEventsResponse {
  events: EventHookEventDto[];
}

export const EVENT_HOOK_TOOL_NAMES = {
  create: "event_hook_create",
  list: "event_hook_list",
  update: "event_hook_update",
  delete: "event_hook_delete",
  enable: "event_hook_enable",
  pause: "event_hook_pause",
  check: "event_hook_check",
  dryRun: "event_hook_dry_run",
} as const;
