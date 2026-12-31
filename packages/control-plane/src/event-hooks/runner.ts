import { eq } from "drizzle-orm";
import {
  EVENT_HOOK_FETCH_TOOL_NAME,
  EVENT_HOOK_POLICY_DOMAIN,
  formatSentinelReason,
  type ApprovalDto,
  type EventHookCheckResponse,
  type EventHookDetectedItem,
  type EventHookDryRunResponse,
  type EventHookDto,
  type EventHookEventDto,
  type EventHookEventKind,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { eventHookEvents, eventHooks } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import {
  detectPromptInjection,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  diffBaseline,
  formatEventHookNotifyMessage,
  formatEventHookTriggerPrompt,
} from "./baseline.js";
import { extractFromResponse } from "./extractor.js";
import { fetchEventHookEndpoint } from "./fetcher.js";
import {
  buildHookAction,
  parseSeenIds,
  toEventHookDto,
  toEventHookEventDto,
  type EventHookRow,
} from "./mapper.js";
import {
  cleanupScriptHookStateFile,
  executeScriptEventHook,
  formatScriptHookNotifyMessage,
  formatScriptHookTriggerPrompt,
  scriptHookStatePath,
  ScriptHookExecutionError,
} from "./script-runner.js";

export const BASE_EVENT_HOOK_BACKOFF_MS = 60_000;
export const MAX_EVENT_HOOK_EXP_BACKOFF_MS = 6 * 3600_000;
export const MAX_EVENT_HOOK_RETRY_AFTER_MS = 24 * 3600_000;

export function computeFailureBackoffUntil(
  nowMs: number,
  consecutiveFailures: number,
): number {
  const exponent = Math.max(0, Math.min(consecutiveFailures - 1, 20));
  const delayMs = Math.min(
    BASE_EVENT_HOOK_BACKOFF_MS * Math.pow(2, exponent),
    MAX_EVENT_HOOK_EXP_BACKOFF_MS,
  );
  return nowMs + delayMs;
}

export function computeRetryAfterBackoffUntil(
  nowMs: number,
  retryAfterSeconds: number | null,
): number | null {
  if (
    retryAfterSeconds === null ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    return null;
  }
  const delayMs = Math.min(
    Math.max(Math.round(retryAfterSeconds * 1_000), 1_000),
    MAX_EVENT_HOOK_RETRY_AFTER_MS,
  );
  return nowMs + delayMs;
}

export interface EventHookApprovedAction
  extends Pick<SentinelAction, "target" | "method" | "path"> {
  scriptCommand?: string | null;
}

export function toApprovedHookAction(source: {
  target: string;
  method: string;
  path?: string | null;
  params?: Record<string, unknown>;
}): EventHookApprovedAction {
  return {
    target: source.target,
    method: source.method,
    path: source.path ?? null,
    ...(source.target.toLowerCase() === "event_hook_script"
      ? {
          scriptCommand:
            typeof source.params?.scriptCommand === "string"
              ? source.params.scriptCommand
              : null,
        }
      : {}),
  };
}

export interface EventHookCheckOptions {
  preApproved?: boolean;
  approvedAction?: EventHookApprovedAction;
  runId?: string | null;
  threadId?: string | null;
  signal?: AbortSignal;
}

export interface EventHookRunnerDeps {
  db: MuseDatabase;
  clock: () => Date;
  orchestrator: ChatOrchestrator;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  notifications: NotificationService;
  fetchFn: typeof fetch;
  sandboxClient?: SandboxClientLike;
  readHookHeaders: (hookId: string) => Record<string, string> | null;
  approvalTimeoutMs: number;
  getRow: (id: string) => EventHookRow | undefined;
  requireRow: (id: string) => EventHookRow;
  broadcastUpdated: (row: EventHookRow) => EventHookDto;
  isClosed: () => boolean;
}

function actionMatchesApproved(
  current: SentinelAction,
  approved: EventHookApprovedAction,
): boolean {
  if (
    current.target.toLowerCase() !== approved.target.toLowerCase() ||
    current.method.toUpperCase() !== approved.method.toUpperCase() ||
    (current.path ?? null) !== (approved.path ?? null)
  ) {
    return false;
  }
  if ("scriptCommand" in approved) {
    const currentCommand =
      typeof current.params.scriptCommand === "string"
        ? current.params.scriptCommand
        : null;
    if (currentCommand !== (approved.scriptCommand ?? null)) {
      return false;
    }
  }
  return true;
}

function isModelUnavailableError(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  return (
    error.code === "MODEL_ROUTE_NOT_CONFIGURED" ||
    error.code === "PROVIDER_NOT_CONFIGURED" ||
    error.code === "NO_MODEL_CONFIGURED" ||
    error.status === 412
  );
}

export class EventHookRunner {
  private readonly deps: EventHookRunnerDeps;
  private readonly inFlight = new Set<string>();

  constructor(deps: EventHookRunnerDeps) {
    this.deps = deps;
  }

  private nowMs(): number {
    return this.deps.clock().getTime();
  }

  private recordEvent(input: {
    hookId: string;
    kind: EventHookEventKind;
    newItemCount?: number;
    items?: readonly EventHookDetectedItem[];
    runId?: string | null;
    summary?: string | null;
  }): EventHookEventDto {
    const inserted = this.deps.db
      .insert(eventHookEvents)
      .values({
        hookId: input.hookId,
        kind: input.kind,
        newItemCount: input.newItemCount ?? 0,
        items: JSON.stringify((input.items ?? []).slice(0, 20)),
        runId: input.runId ?? null,
        summary: input.summary ?? null,
        createdAt: this.nowMs(),
      })
      .returning()
      .get();
    return toEventHookEventDto(inserted);
  }

  handleApprovalUpdated(approval: ApprovalDto): void {
    if (this.deps.isClosed() || approval.status === "pending") return;
    const hook = this.deps.db
      .select()
      .from(eventHooks)
      .where(eq(eventHooks.pendingApprovalId, approval.id))
      .get();
    if (!hook) return;
    const nowMs = this.nowMs();
    if (approval.status === "approved" || approval.status === "edited") {
      this.deps.db
        .update(eventHooks)
        .set({ pendingApprovalId: null, updatedAt: nowMs })
        .where(eq(eventHooks.id, hook.id))
        .run();
      if (!hook.enabled) return;
      const currentAction = buildHookAction(hook);
      const approvedTarget = toApprovedHookAction(approval);
      if (!actionMatchesApproved(currentAction, approvedTarget)) return;
      queueMicrotask(() => {
        if (this.deps.isClosed()) return;
        void this.checkNow(hook.id, {
          preApproved: true,
          approvedAction: approvedTarget,
        }).catch(() => undefined);
      });
      return;
    }
    const status =
      approval.status === "denied" ? "approval_denied" : "approval_expired";
    const errorMessage =
      approval.status === "denied"
        ? approval.feedback || "Owner denied Event Hook request"
        : "Approval expired before the Owner responded";
    this.deps.db
      .update(eventHooks)
      .set({
        pendingApprovalId: null,
        lastStatus: status,
        lastError: errorMessage,
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, hook.id))
      .run();
    const refreshed = this.deps.getRow(hook.id);
    if (refreshed) this.deps.broadcastUpdated(refreshed);
  }

  async checkNow(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookCheckResponse> {
    const row = this.deps.requireRow(id);
    const nowMs = this.nowMs();
    if (this.inFlight.has(id)) {
      return {
        hook: toEventHookDto(row),
        outcome:
          (row.lastStatus as EventHookCheckResponse["outcome"]) ?? "no_change",
        baselineCount: parseSeenIds(row.seenIds).length,
        newItems: [],
        runId: row.lastRunId,
        approvalId: row.pendingApprovalId,
        error: null,
      };
    }

    const currentAction = buildHookAction(row);
    const honorPreApproved =
      Boolean(options.preApproved) &&
      (!options.approvedAction ||
        actionMatchesApproved(currentAction, options.approvedAction));

    if (!honorPreApproved) {
      const gateResult = this.evaluateSentinelGate(row, currentAction, options, nowMs);
      if (gateResult) return gateResult;
    }

    this.inFlight.add(id);
    try {
      if (row.kind === "script") {
        return await this.executeScriptCheck(row, options);
      }
      return await this.executeFetchAndDiff(row, options);
    } finally {
      this.inFlight.delete(id);
    }
  }

  async dryRun(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookDryRunResponse> {
    const row = this.deps.requireRow(id);
    const hookDto = toEventHookDto(row);
    const currentAction = buildHookAction(row);
    const honorPreApproved =
      Boolean(options.preApproved) &&
      (!options.approvedAction ||
        actionMatchesApproved(currentAction, options.approvedAction));

    if (!honorPreApproved) {
      const decision = this.deps.sentinel.evaluate(currentAction, {
        runId: options.runId ?? null,
      });
      if (decision.effect === "deny") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "blocked",
          outcome: "blocked",
          baselineCount: hookDto.seenCount,
          items: [],
          newItems: [],
          summary: null,
          error: decision.reason,
        };
      }
      if (decision.effect === "ask") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "waiting_approval",
          outcome: "waiting_approval",
          baselineCount: hookDto.seenCount,
          items: [],
          newItems: [],
          summary: null,
          error: decision.reason,
        };
      }
    }

    if (row.kind === "script") {
      return this.executeScriptDryRun(row, hookDto, options);
    }
    return this.executeHttpDryRun(row, hookDto, options);
  }

  private async executeScriptDryRun(
    row: EventHookRow,
    hookDto: EventHookDto,
    options: EventHookCheckOptions,
  ): Promise<EventHookDryRunResponse> {
    try {
      const result = await executeScriptEventHook({
        row,
        dryRun: true,
        sandboxClient: this.deps.sandboxClient,
        sentinel: this.deps.sentinel,
        signal: options.signal,
      });
      const isWake = result.decision === "wake";
      return {
        hook: hookDto,
        dryRun: true,
        decision: result.decision,
        outcome: isWake ? "triggered" : "no_change",
        baselineCount: hookDto.seenCount,
        items: result.items,
        newItems: isWake ? result.items : [],
        summary: result.summary,
        stdout: result.stdout,
        stderr: result.stderr,
        ...(result.statePreview !== undefined
          ? { statePreview: result.statePreview }
          : {}),
        error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof ScriptHookExecutionError) {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "failed",
          outcome: "failed",
          baselineCount: hookDto.seenCount,
          items: [],
          newItems: [],
          summary: null,
          stdout: error.stdout,
          stderr: error.stderr,
          ...(error.statePreview !== undefined
            ? { statePreview: error.statePreview }
            : {}),
          error: message,
        };
      }
      return {
        hook: hookDto,
        dryRun: true,
        decision: "failed",
        outcome: "failed",
        baselineCount: hookDto.seenCount,
        items: [],
        newItems: [],
        summary: null,
        stdout: null,
        stderr: null,
        error: message,
      };
    }
  }

  private async executeHttpDryRun(
    row: EventHookRow,
    hookDto: EventHookDto,
    options: EventHookCheckOptions,
  ): Promise<EventHookDryRunResponse> {
    try {
      const fetched = await fetchEventHookEndpoint({
        hookId: row.id,
        hookSourceName: formatEventHookSourceName(row.name),
        url: row.url,
        method: hookDto.method,
        headers: this.deps.readHookHeaders(row.id),
        body: row.body,
        sentinel: this.deps.sentinel,
        fetchFn: this.deps.fetchFn,
        threadId: row.threadId,
        runId: options.runId ?? null,
        recordAudit: false,
        signal: options.signal,
      });
      const extracted = extractFromResponse(
        {
          url: row.url,
          extractMode: hookDto.extractMode,
          itemsPath: row.itemsPath,
          idField: row.idField,
          titleField: row.titleField,
          urlField: row.urlField,
          urlTemplate: row.urlTemplate,
          summaryField: row.summaryField,
          regexMatch: row.regexMatch,
        },
        fetched.body,
        fetched.contentType,
      );
      const diff = diffBaseline(
        {
          baselineStatus: hookDto.baselineStatus,
          seenIds: parseSeenIds(row.seenIds),
          lastDigest: row.lastDigest,
        },
        extracted,
        row.seedOnFirstRun,
      );
      const allItems =
        extracted.kind === "items" ? extracted.items : [extracted.item];
      if (diff.outcome === "baseline_seeded") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "baseline_seeded",
          outcome: "baseline_seeded",
          baselineCount: diff.baselineCount,
          items: allItems,
          newItems: [],
          summary: `Would seed baseline with ${diff.baselineCount} item(s)`,
          error: null,
        };
      }
      if (diff.outcome === "no_change") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "silent",
          outcome: "no_change",
          baselineCount: diff.baselineCount,
          items: allItems,
          newItems: [],
          summary: null,
          error: null,
        };
      }
      const summary =
        diff.newItems
          .slice(0, 3)
          .map((item) => item.title ?? item.id)
          .join(", ") || null;
      return {
        hook: hookDto,
        dryRun: true,
        decision: "wake",
        outcome: "triggered",
        baselineCount: diff.baselineCount,
        items: allItems,
        newItems: diff.newItems,
        summary,
        error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        hook: hookDto,
        dryRun: true,
        decision: "failed",
        outcome: "failed",
        baselineCount: hookDto.seenCount,
        items: [],
        newItems: [],
        summary: null,
        error: message,
      };
    }
  }

  private evaluateSentinelGate(
    row: EventHookRow,
    action: SentinelAction,
    options: EventHookCheckOptions,
    nowMs: number,
  ): EventHookCheckResponse | null {
    const decision = this.deps.sentinel.evaluate(action, {
      runId: options.runId ?? null,
    });
    if (decision.effect === "deny") {
      this.deps.sentinel.audit.append(action, decision, {
        threadId: row.threadId,
        runId: options.runId ?? null,
        toolCallId: null,
        toolName: EVENT_HOOK_FETCH_TOOL_NAME,
        approvalId: null,
        createdAt: nowMs,
      });
      this.deps.db
        .update(eventHooks)
        .set({
          lastCheckedAt: nowMs,
          lastStatus: "blocked",
          lastError: decision.reason,
          pendingApprovalId: null,
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, row.id))
        .run();
      this.recordEvent({ hookId: row.id, kind: "blocked", summary: decision.reason });
      const hook = this.deps.broadcastUpdated(this.deps.requireRow(row.id));
      return {
        hook,
        outcome: "blocked",
        baselineCount: hook.seenCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: decision.reason,
      };
    }
    if (decision.effect === "ask") {
      if (row.pendingApprovalId) {
        const existing = this.deps.sentinel.approvals.get(row.pendingApprovalId);
        if (
          existing &&
          existing.status === "pending" &&
          Date.parse(existing.expiresAt) > nowMs
        ) {
          const hook = toEventHookDto(row);
          return {
            hook,
            outcome: "waiting_approval",
            baselineCount: hook.seenCount,
            newItems: [],
            runId: null,
            approvalId: existing.id,
            error: null,
          };
        }
      }
      const approval = this.deps.sentinel.approvals.create({
        runId: options.runId ?? null,
        threadId: row.threadId,
        toolCallId: null,
        toolName: EVENT_HOOK_FETCH_TOOL_NAME,
        action,
        policyDomain: EVENT_HOOK_POLICY_DOMAIN,
        sourceKind: "event_hook",
        sourceId: row.id,
        sourceName: formatEventHookSourceName(row.name),
        createdAt: nowMs,
        expiresAt: nowMs + this.deps.approvalTimeoutMs,
      });
      this.deps.sentinel.audit.append(action, decision, {
        threadId: row.threadId,
        runId: options.runId ?? null,
        toolCallId: null,
        toolName: EVENT_HOOK_FETCH_TOOL_NAME,
        approvalId: approval.id,
        createdAt: nowMs,
      });
      this.deps.realtime.broadcast({
        type: "approval.created",
        threadId: row.threadId,
        runId: options.runId ?? null,
        approval,
      });
      this.deps.db
        .update(eventHooks)
        .set({
          pendingApprovalId: approval.id,
          lastStatus: "waiting_approval",
          lastError: null,
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, row.id))
        .run();
      const hook = this.deps.broadcastUpdated(this.deps.requireRow(row.id));
      return {
        hook,
        outcome: "waiting_approval",
        baselineCount: hook.seenCount,
        newItems: [],
        runId: null,
        approvalId: approval.id,
        error: null,
      };
    }
    this.deps.sentinel.audit.append(action, decision, {
      threadId: row.threadId,
      runId: options.runId ?? null,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      approvalId: null,
      createdAt: nowMs,
    });
    return null;
  }

  private async executeScriptCheck(
    row: EventHookRow,
    options: EventHookCheckOptions,
  ): Promise<EventHookCheckResponse> {
    const initialDto = toEventHookDto(row);
    try {
      const result = await executeScriptEventHook({
        row,
        dryRun: false,
        sandboxClient: this.deps.sandboxClient,
        sentinel: this.deps.sentinel,
        signal: options.signal,
      });
      const nowMs = this.nowMs();
      const latest = this.deps.getRow(row.id);
      if (!latest) {
        cleanupScriptHookStateFile(this.deps.sandboxClient, row.id);
        return {
          hook: initialDto,
          outcome: "no_change",
          baselineCount: initialDto.seenCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }
      if (
        latest.kind !== "script" ||
        latest.scriptPath !== row.scriptPath ||
        latest.scriptCommand !== row.scriptCommand ||
        (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
      ) {
        if (
          latest.scriptPath !== row.scriptPath ||
          (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
        ) {
          cleanupScriptHookStateFile(this.deps.sandboxClient, row.id);
        }
        const dto = toEventHookDto(latest);
        return {
          hook: dto,
          outcome: "no_change",
          baselineCount: dto.seenCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }

      if (result.stateSerialized !== null && this.deps.sandboxClient) {
        const statePath = scriptHookStatePath(latest.id);
        if (statePath) {
          await this.deps.sandboxClient.writeFile(
            statePath,
            result.stateSerialized,
            { signal: options.signal },
          );
        }
      }

      const nextBackoffUntil = computeRetryAfterBackoffUntil(
        nowMs,
        result.retryAfterSeconds,
      );
      const nextSnapshot =
        result.state !== undefined
          ? JSON.stringify(result.state)
          : result.summary !== null
            ? JSON.stringify(result.summary)
            : latest.lastSnapshot;

      if (result.decision === "silent") {
        this.deps.db
          .update(eventHooks)
          .set({
            baselineStatus: "seeded",
            lastSnapshot: nextSnapshot,
            consecutiveFailures: 0,
            pendingApprovalId: null,
            backoffUntil: nextBackoffUntil,
            lastCheckedAt: nowMs,
            lastStatus: "no_change",
            lastError: null,
            updatedAt: nowMs,
          })
          .where(eq(eventHooks.id, latest.id))
          .run();
        const hook = this.deps.broadcastUpdated(this.deps.requireRow(latest.id));
        return {
          hook,
          outcome: "no_change",
          baselineCount: hook.seenCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }

      const runId = this.dispatchTrigger(latest, result.items, nowMs, {
        summary: result.summary,
        isScript: true,
        promptInjection: result.promptInjection,
      });
      const disableNow = latest.disableAfterRun === true;
      this.deps.db
        .update(eventHooks)
        .set({
          baselineStatus: "seeded",
          lastSnapshot: nextSnapshot,
          consecutiveFailures: 0,
          pendingApprovalId: null,
          backoffUntil: disableNow ? null : nextBackoffUntil,
          triggerCount: latest.triggerCount + 1,
          lastCheckedAt: nowMs,
          lastTriggeredAt: nowMs,
          lastRunId: runId,
          lastStatus: "triggered",
          lastError: null,
          ...(disableNow
            ? { enabled: false, pausedReason: "completed" as const }
            : {}),
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, latest.id))
        .run();
      const summary =
        result.summary ??
        (result.items
          .slice(0, 3)
          .map((item) => item.title ?? item.id)
          .join(", ") || null);
      const event = this.recordEvent({
        hookId: latest.id,
        kind: "triggered",
        newItemCount: result.items.length,
        items: result.items,
        runId,
        summary,
      });
      const hook = this.deps.broadcastUpdated(this.deps.requireRow(latest.id));
      this.deps.realtime.broadcast({ type: "event_hook.triggered", hook, event });
      return {
        hook,
        outcome: "triggered",
        baselineCount: hook.seenCount,
        newItems: result.items,
        runId,
        approvalId: null,
        error: null,
      };
    } catch (error) {
      return this.recordFailure(row.id, initialDto, error, this.nowMs());
    }
  }

  private async executeFetchAndDiff(
    row: EventHookRow,
    options: EventHookCheckOptions,
  ): Promise<EventHookCheckResponse> {
    const initialDto = toEventHookDto(row);
    try {
      const fetched = await fetchEventHookEndpoint({
        hookId: row.id,
        hookSourceName: formatEventHookSourceName(row.name),
        url: row.url,
        method: initialDto.method,
        headers: this.deps.readHookHeaders(row.id),
        body: row.body,
        sentinel: this.deps.sentinel,
        fetchFn: this.deps.fetchFn,
        threadId: row.threadId,
        runId: options.runId ?? null,
        signal: options.signal,
      });
      const nowMs = this.nowMs();
      const latest = this.deps.getRow(row.id);
      if (!latest) {
        return {
          hook: initialDto,
          outcome: "no_change",
          baselineCount: initialDto.seenCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }
      // Discard stale fetch result if URL changed or baseline was reset mid-flight.
      if (
        latest.url !== row.url ||
        (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
      ) {
        const dto = toEventHookDto(latest);
        return {
          hook: dto,
          outcome: "no_change",
          baselineCount: dto.seenCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }

      const latestDto = toEventHookDto(latest);
      const extracted = extractFromResponse(
        {
          url: latest.url,
          extractMode: latestDto.extractMode,
          itemsPath: latest.itemsPath,
          idField: latest.idField,
          titleField: latest.titleField,
          urlField: latest.urlField,
          urlTemplate: latest.urlTemplate,
          summaryField: latest.summaryField,
          regexMatch: latest.regexMatch,
        },
        fetched.body,
        fetched.contentType,
      );
      const diff = diffBaseline(
        {
          baselineStatus: latestDto.baselineStatus,
          seenIds: parseSeenIds(latest.seenIds),
          lastDigest: latest.lastDigest,
        },
        extracted,
        latest.seedOnFirstRun,
      );
      if (diff.outcome === "baseline_seeded") {
        this.deps.db
          .update(eventHooks)
          .set({
            baselineStatus: "seeded",
            seenIds: JSON.stringify(diff.nextSeenIds),
            lastDigest: diff.nextDigest,
            lastSnapshot: JSON.stringify(diff.nextSnapshot),
            consecutiveFailures: 0,
            backoffUntil: null,
            pendingApprovalId: null,
            lastCheckedAt: nowMs,
            lastStatus: "baseline_seeded",
            lastError: null,
            updatedAt: nowMs,
          })
          .where(eq(eventHooks.id, latest.id))
          .run();
        this.recordEvent({
          hookId: latest.id,
          kind: "baseline_seeded",
          newItemCount: diff.baselineCount,
          summary: null,
        });
        const hook = this.deps.broadcastUpdated(this.deps.requireRow(latest.id));
        return {
          hook,
          outcome: "baseline_seeded",
          baselineCount: diff.baselineCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }
      if (diff.outcome === "no_change") {
        this.deps.db
          .update(eventHooks)
          .set({
            consecutiveFailures: 0,
            backoffUntil: null,
            pendingApprovalId: null,
            lastCheckedAt: nowMs,
            lastStatus: "no_change",
            lastError: null,
            updatedAt: nowMs,
          })
          .where(eq(eventHooks.id, latest.id))
          .run();
        const hook = this.deps.broadcastUpdated(this.deps.requireRow(latest.id));
        return {
          hook,
          outcome: "no_change",
          baselineCount: diff.baselineCount,
          newItems: [],
          runId: null,
          approvalId: null,
          error: null,
        };
      }

      const runId = this.dispatchTrigger(latest, diff.newItems, nowMs);
      const disableNow = latest.disableAfterRun === true;
      this.deps.db
        .update(eventHooks)
        .set({
          baselineStatus: "seeded",
          seenIds: JSON.stringify(diff.nextSeenIds),
          lastDigest: diff.nextDigest,
          lastSnapshot: JSON.stringify(diff.nextSnapshot),
          consecutiveFailures: 0,
          backoffUntil: null,
          pendingApprovalId: null,
          triggerCount: latest.triggerCount + 1,
          lastCheckedAt: nowMs,
          lastTriggeredAt: nowMs,
          lastRunId: runId,
          lastStatus: "triggered",
          lastError: null,
          ...(disableNow
            ? { enabled: false, pausedReason: "completed" as const }
            : {}),
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, latest.id))
        .run();
      const summary = diff.newItems
        .slice(0, 3)
        .map((item) => item.title ?? item.id)
        .join(", ");
      const event = this.recordEvent({
        hookId: latest.id,
        kind: "triggered",
        newItemCount: diff.newItems.length,
        items: diff.newItems,
        runId,
        summary,
      });
      const hook = this.deps.broadcastUpdated(this.deps.requireRow(latest.id));
      this.deps.realtime.broadcast({ type: "event_hook.triggered", hook, event });
      return {
        hook,
        outcome: "triggered",
        baselineCount: diff.baselineCount,
        newItems: diff.newItems,
        runId,
        approvalId: null,
        error: null,
      };
    } catch (error) {
      return this.recordFailure(row.id, initialDto, error, this.nowMs());
    }
  }

  private recordFailure(
    hookId: string,
    fallbackDto: EventHookDto,
    error: unknown,
    nowMs: number,
  ): EventHookCheckResponse {
    const message = error instanceof Error ? error.message : String(error);
    const current = this.deps.getRow(hookId);
    if (!current) {
      return {
        hook: fallbackDto,
        outcome: "failed",
        baselineCount: fallbackDto.seenCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: message,
      };
    }
    const failures = current.consecutiveFailures + 1;
    const shouldPause = current.enabled && failures >= current.failureThreshold;
    const backoffUntil = computeFailureBackoffUntil(nowMs, failures);
    this.deps.db
      .update(eventHooks)
      .set({
        consecutiveFailures: failures,
        backoffUntil,
        enabled: shouldPause ? false : current.enabled,
        pausedReason: shouldPause
          ? "consecutive_failures"
          : current.pausedReason,
        pendingApprovalId: null,
        lastCheckedAt: nowMs,
        lastStatus: "failed",
        lastError: message,
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, current.id))
      .run();
    this.recordEvent({ hookId: current.id, kind: "failed", summary: message });
    const hook = this.deps.broadcastUpdated(this.deps.requireRow(current.id));
    if (shouldPause) {
      this.deps.notifications.track(
        this.deps.notifications.notifyRoutinePaused({
          routineId: current.id,
          routineName: current.name,
          threadId: current.threadId,
          reason: "consecutive_failures",
          message: `Event Hook failed ${failures} consecutive times: ${message}`,
          sourceKind: "event_hook",
        }),
      );
    }
    return {
      hook,
      outcome: "failed",
      baselineCount: hook.seenCount,
      newItems: [],
      runId: null,
      approvalId: null,
      error: message,
    };
  }

  private recordPromptInjectionAudit(
    row: EventHookRow,
    injection: PromptInjectionDetection,
    runId: string | null,
    nowMs: number,
  ): void {
    const categories = injection.categories.join(", ");
    this.deps.sentinel.audit.append(
      buildHookAction(row),
      {
        effect: "ask",
        source: "security",
        policyId: null,
        policyName: null,
        reason: formatSentinelReason("prompt_injection_detected", {
          source: formatEventHookSourceName(row.name),
          categories,
        }),
        reasonCode: "prompt_injection_detected",
        reasonParams: {
          source: formatEventHookSourceName(row.name),
          categories,
        },
      },
      {
        threadId: row.threadId,
        runId,
        toolCallId: null,
        toolName: EVENT_HOOK_FETCH_TOOL_NAME,
        approvalId: null,
        createdAt: nowMs,
      },
    );
  }

  private dispatchNotify(
    row: EventHookRow,
    newItems: readonly EventHookDetectedItem[],
    nowMs: number,
    context: {
      summary?: string | null;
      isScript: boolean;
      promptInjection: PromptInjectionDetection;
    },
  ): void {
    if (context.promptInjection.detected) {
      this.recordPromptInjectionAudit(row, context.promptInjection, null, nowMs);
    }
    const content = context.isScript
      ? formatScriptHookNotifyMessage({
          hookName: row.name,
          summary: context.summary ?? null,
          newItems,
          promptInjection: context.promptInjection,
        })
      : formatEventHookNotifyMessage({
          hookName: row.name,
          url: row.url,
          newItems,
          promptInjection: context.promptInjection,
        });
    this.deps.orchestrator.appendMessageToThread({
      threadId: row.threadId,
      role: "assistant",
      content,
    });
    this.deps.notifications.track(
      this.deps.notifications.notifyRunCompleted({
        runId: null,
        threadId: row.threadId,
        summary: content.slice(0, 240),
        routineName: formatEventHookSourceName(row.name),
        runKind: "event_hook",
      }),
    );
  }

  private dispatchTrigger(
    row: EventHookRow,
    newItems: readonly EventHookDetectedItem[],
    nowMs: number,
    context: {
      summary?: string | null;
      isScript?: boolean;
      promptInjection?: PromptInjectionDetection;
    } = {},
  ): string | null {
    const mode = toEventHookDto(row).actionMode;
    const isScript = context.isScript === true || row.kind === "script";
    const injection =
      context.promptInjection ??
      detectPromptInjection(
        JSON.stringify({ summary: context.summary ?? null, items: newItems }),
      );
    if (mode === "run") {
      try {
        const prompt = isScript
          ? formatScriptHookTriggerPrompt({
              hookName: row.name,
              scriptPath: row.scriptPath ?? "script",
              url: row.url,
              instruction: row.instruction,
              summary: context.summary ?? null,
              newItems,
            })
          : formatEventHookTriggerPrompt({
              hookName: row.name,
              url: row.url,
              instruction: row.instruction,
              newItems,
            });
        const run = this.deps.orchestrator.startEventHookRun({
          eventHookId: row.id,
          hookName: row.name,
          threadId: row.threadId,
          content: prompt,
        });
        if (injection.detected) {
          this.deps.sentinel.markRunTainted(run.id, "prompt_injection_detected");
          this.recordPromptInjectionAudit(row, injection, run.id, nowMs);
        }
        return run.id;
      } catch (error) {
        if (!isModelUnavailableError(error)) throw error;
      }
    }
    this.dispatchNotify(row, newItems, nowMs, {
      summary: context.summary ?? null,
      isScript,
      promptInjection: injection,
    });
    return null;
  }
}
