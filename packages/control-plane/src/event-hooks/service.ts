import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  DEFAULT_EVENT_HOOK_CRON,
  DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD,
  DEFAULT_OWNER_TIMEZONE,
  MAIN_THREAD_ID,
  type EventHookCheckResponse,
  type EventHookCreateRequest,
  type EventHookDryRunResponse,
  type EventHookDto,
  type EventHookEventDto,
  type EventHookKind,
  type EventHookPauseReason,
  type EventHookScriptCommand,
  type EventHookUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { eventHookEvents, eventHooks, runs, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  computeNextRunAt,
  resolveRoutineTimezone,
  validateTimezone,
} from "../routines/routine-schedule-time.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import type { Vault } from "../vault/vault.js";
import { assertValidHookUrlSyntax } from "./fetcher.js";
import {
  buildHookAction,
  buildHookHttpAction,
  toEventHookDto,
  toEventHookEventDto,
  type EventHookRow,
} from "./mapper.js";
import {
  EventHookRunner,
  toApprovedHookAction,
  type EventHookApprovedAction,
  type EventHookCheckOptions,
} from "./runner.js";
import {
  assertSafeScriptPath,
  cleanupScriptHookStateFile,
  resolveScriptInterpreter,
} from "./script-runner.js";

export {
  toApprovedHookAction,
  type EventHookApprovedAction,
  type EventHookCheckOptions,
} from "./runner.js";

const VAULT_EVENT_HOOK_SCOPE = "event_hook";
const NESTED_QUANTIFIER_RE = /\([^)]*(?:\+|\*|\{\d*,\d*\})[^)]*\)\s*(?:\+|\*|\{\d*,\d*\})/;

export interface EventHookServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  orchestrator: ChatOrchestrator;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  notifications: NotificationService;
  sandboxClient?: SandboxClientLike;
  getOwnerTimezone?: () => string;
  fetchImpl?: typeof fetch;
  approvalTimeoutMs?: number;
  sweepIntervalMs?: number;
}

function validateRegex(pattern: string | null | undefined): string | null {
  if (!pattern || !pattern.trim()) return null;
  const trimmed = pattern.trim();
  if (NESTED_QUANTIFIER_RE.test(trimmed)) {
    throw new AppError(
      400,
      "INVALID_REGEX",
      "regexMatch pattern contains unsupported nested quantifiers",
    );
  }
  try {
    new RegExp(trimmed, "g");
    return trimmed;
  } catch (error) {
    throw new AppError(
      400,
      "INVALID_REGEX",
      `Invalid regexMatch pattern: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function vaultHeadersName(hookId: string): string {
  return `${hookId}:headers`;
}

function resolveValidatedTarget(input: {
  kind: EventHookKind;
  url: string | null | undefined;
  scriptPath: string | null | undefined;
  scriptCommand: EventHookScriptCommand | null | undefined;
}): {
  url: string;
  scriptPath: string | null;
  scriptCommand: EventHookScriptCommand | null;
} {
  const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
  if (input.kind === "script") {
    const safeScriptPath = assertSafeScriptPath(input.scriptPath);
    resolveScriptInterpreter(safeScriptPath, input.scriptCommand ?? null);
    const validatedUrl = rawUrl ? assertValidHookUrlSyntax(rawUrl).toString() : "";
    return {
      url: validatedUrl,
      scriptPath: safeScriptPath,
      scriptCommand: input.scriptCommand ?? null,
    };
  }
  if (!rawUrl) {
    throw new AppError(400, "INVALID_URL", "Event Hook URL is required");
  }
  const validatedUrl = assertValidHookUrlSyntax(rawUrl).toString();
  return {
    url: validatedUrl,
    scriptPath: null,
    scriptCommand: null,
  };
}

export class EventHookService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly orchestrator: ChatOrchestrator;
  private readonly sentinel: SentinelService;
  private readonly realtime: RealtimeHub;
  private readonly sandboxClient?: SandboxClientLike;
  private readonly getOwnerTimezone: () => string;
  private readonly runner: EventHookRunner;
  private readonly timer: ReturnType<typeof setInterval> | null;
  private readonly unsubscribeApproval: () => void;
  private closed = false;

  constructor(options: EventHookServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
    this.orchestrator = options.orchestrator;
    this.sentinel = options.sentinel;
    this.realtime = options.realtime;
    this.sandboxClient = options.sandboxClient;
    this.getOwnerTimezone =
      options.getOwnerTimezone ?? (() => DEFAULT_OWNER_TIMEZONE);
    this.runner = new EventHookRunner({
      db: options.db,
      clock: options.clock,
      orchestrator: options.orchestrator,
      sentinel: options.sentinel,
      realtime: options.realtime,
      notifications: options.notifications,
      fetchFn:
        options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)),
      sandboxClient: options.sandboxClient,
      readHookHeaders: (hookId) => this.readVaultHeaders(hookId),
      approvalTimeoutMs:
        options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS,
      getRow: (id) => this.getRow(id),
      requireRow: (id) => this.requireRow(id),
      broadcastUpdated: (row) => this.broadcastUpdated(row),
      isClosed: () => this.closed,
    });
    this.recoverEnabledSchedules();
    this.unsubscribeApproval = this.sentinel.approvals.onUpdated((approval) => {
      this.runner.handleApprovalUpdated(approval);
    });
    const sweepMs = options.sweepIntervalMs ?? 5_000;
    if (sweepMs > 0) {
      this.timer = setInterval(() => {
        void this.tick();
      }, sweepMs);
      this.timer.unref?.();
    } else {
      this.timer = null;
    }
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private effectiveTimezone(row: Pick<EventHookRow, "timezone">): string {
    return resolveRoutineTimezone(row.timezone, this.getOwnerTimezone());
  }

  private readVaultHeaders(hookId: string): Record<string, string> | null {
    const raw = this.vault.getSecret(VAULT_EVENT_HOOK_SCOPE, vaultHeadersName(hookId));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "string") out[k] = v;
        }
        return Object.keys(out).length > 0 ? out : null;
      }
    } catch {
      // Ignore malformed stored Vault JSON.
    }
    return null;
  }

  private writeVaultHeaders(
    hookId: string,
    headers: Record<string, string> | null,
  ): string | null {
    if (!headers || Object.keys(headers).length === 0) {
      this.vault.deleteSecret(VAULT_EVENT_HOOK_SCOPE, vaultHeadersName(hookId));
      return null;
    }
    this.vault.putSecret(
      VAULT_EVENT_HOOK_SCOPE,
      vaultHeadersName(hookId),
      JSON.stringify(headers),
    );
    return JSON.stringify(Object.keys(headers));
  }

  private cancelPendingApproval(approvalId: string | null): void {
    if (!approvalId) return;
    const cancelled = this.sentinel.approvals.cancel(approvalId, this.nowMs());
    if (cancelled && cancelled.status === "cancelled") {
      this.realtime.broadcast({
        type: "approval.updated",
        threadId: cancelled.threadId,
        runId: cancelled.runId,
        approval: cancelled,
      });
    }
  }

  private getRow(id: string): EventHookRow | undefined {
    return this.db.select().from(eventHooks).where(eq(eventHooks.id, id)).get();
  }

  private requireRow(id: string): EventHookRow {
    const row = this.getRow(id);
    if (!row) {
      throw new AppError(
        404,
        "EVENT_HOOK_NOT_FOUND",
        `Event Hook ${id} was not found`,
      );
    }
    return row;
  }

  private ensureThreadExists(threadId: string): void {
    this.orchestrator.ensureMainThread();
    const row = this.db
      .select({ id: threads.id })
      .from(threads)
      .where(eq(threads.id, threadId))
      .get();
    if (!row) {
      throw new AppError(404, "THREAD_NOT_FOUND", `Thread ${threadId} was not found`);
    }
  }

  private broadcastUpdated(row: EventHookRow): EventHookDto {
    const hook = toEventHookDto(row);
    this.realtime.broadcast({ type: "event_hook.updated", hook });
    return hook;
  }

  private recoverEnabledSchedules(): void {
    const now = this.clock();
    const nowMs = now.getTime();
    const enabled = this.db
      .select()
      .from(eventHooks)
      .where(eq(eventHooks.enabled, true))
      .all();
    for (const row of enabled) {
      try {
        const nextCheckAt = computeNextRunAt(
          row.cronExpression,
          now,
          this.effectiveTimezone(row),
        );
        if (row.nextCheckAt === null || row.nextCheckAt < nowMs) {
          this.db
            .update(eventHooks)
            .set({ nextCheckAt, updatedAt: nowMs })
            .where(eq(eventHooks.id, row.id))
            .run();
        }
      } catch {
        this.db
          .update(eventHooks)
          .set({
            enabled: false,
            pausedReason: "owner",
            lastStatus: "failed",
            lastError: "Invalid stored Cron expression",
            updatedAt: nowMs,
          })
          .where(eq(eventHooks.id, row.id))
          .run();
      }
    }
  }

  rescheduleAll(): EventHookDto[] {
    const now = this.clock();
    const nowMs = now.getTime();
    const rows = this.db.select().from(eventHooks).all();
    const updated: EventHookDto[] = [];
    for (const row of rows) {
      try {
        const nextCheckAt = computeNextRunAt(
          row.cronExpression,
          now,
          this.effectiveTimezone(row),
        );
        this.db
          .update(eventHooks)
          .set({ nextCheckAt, updatedAt: nowMs })
          .where(eq(eventHooks.id, row.id))
          .run();
      } catch {
        this.db
          .update(eventHooks)
          .set({
            enabled: false,
            pausedReason: "owner",
            lastStatus: "failed",
            lastError: "Invalid Cron expression",
            updatedAt: nowMs,
          })
          .where(eq(eventHooks.id, row.id))
          .run();
      }
      updated.push(this.broadcastUpdated(this.requireRow(row.id)));
    }
    return updated;
  }

  list(): EventHookDto[] {
    return this.db
      .select()
      .from(eventHooks)
      .orderBy(desc(eventHooks.createdAt), desc(eventHooks.id))
      .all()
      .map(toEventHookDto);
  }

  get(id: string): EventHookDto | null {
    const row = this.getRow(id);
    return row ? toEventHookDto(row) : null;
  }

  listEvents(hookId: string, limit = 50): EventHookEventDto[] {
    this.requireRow(hookId);
    const bounded = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return this.db
      .select()
      .from(eventHookEvents)
      .where(eq(eventHookEvents.hookId, hookId))
      .orderBy(desc(eventHookEvents.createdAt), desc(eventHookEvents.id))
      .limit(bounded)
      .all()
      .map(toEventHookEventDto);
  }

  buildHttpActionById(id: string): SentinelAction {
    return buildHookHttpAction(this.requireRow(id));
  }

  buildActionById(id: string): SentinelAction {
    return buildHookAction(this.requireRow(id));
  }

  findApprovedActionForToolCall(
    runId: string | null | undefined,
    toolCallId: string | null | undefined,
  ): EventHookApprovedAction | undefined {
    if (!runId || !toolCallId) return undefined;
    const approval = this.sentinel.approvals
      .list({ runId })
      .find(
        (entry) =>
          entry.toolCallId === toolCallId &&
          (entry.status === "approved" || entry.status === "edited"),
      );
    if (!approval) return undefined;
    return toApprovedHookAction(approval);
  }

  create(input: EventHookCreateRequest): EventHookDto {
    const now = this.clock();
    const nowMs = now.getTime();
    const kind: EventHookKind = input.kind ?? "http";
    const target = resolveValidatedTarget({
      kind,
      url: input.url,
      scriptPath: input.scriptPath,
      scriptCommand: input.scriptCommand,
    });
    const cronExpression = (
      input.cronExpression ??
      input.schedule ??
      DEFAULT_EVENT_HOOK_CRON
    ).trim();
    let timezone: string | null = null;
    if (input.timezone !== undefined && input.timezone !== null) {
      validateTimezone(input.timezone);
      timezone = input.timezone.trim();
    }
    const nextCheckAt = computeNextRunAt(
      cronExpression,
      now,
      resolveRoutineTimezone(timezone, this.getOwnerTimezone()),
    );
    const threadId = input.threadId?.trim() || MAIN_THREAD_ID;
    this.ensureThreadExists(threadId);
    const regexMatch = validateRegex(input.regexMatch);
    const enabled = input.enabled ?? true;
    const id = randomUUID();
    const headerNamesJson = this.writeVaultHeaders(id, input.headers ?? null);
    const row: EventHookRow = {
      id,
      name: input.name.trim(),
      kind,
      url: target.url,
      scriptPath: target.scriptPath,
      scriptCommand: target.scriptCommand,
      method: input.method ?? "GET",
      headers: headerNamesJson,
      body: input.body ?? null,
      cronExpression,
      timezone,
      extractMode: input.extractMode ?? "json_items",
      itemsPath: input.itemsPath?.trim() || null,
      idField: input.idField?.trim() || null,
      titleField: input.titleField?.trim() || null,
      urlField: input.urlField?.trim() || null,
      urlTemplate: input.urlTemplate?.trim() || null,
      summaryField: input.summaryField?.trim() || null,
      regexMatch,
      actionMode: input.actionMode ?? "run",
      instruction: input.instruction?.trim() ?? "",
      threadId,
      seedOnFirstRun: input.seedOnFirstRun ?? true,
      disableAfterRun: input.disableAfterRun ?? false,
      baselineStatus: "unseeded",
      seenIds: "[]",
      lastDigest: null,
      lastSnapshot: null,
      enabled,
      consecutiveFailures: 0,
      failureThreshold:
        input.failureThreshold ?? DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD,
      pausedReason: enabled ? null : "owner",
      backoffUntil: null,
      pendingApprovalId: null,
      triggerCount: 0,
      lastCheckedAt: null,
      lastTriggeredAt: null,
      lastRunId: null,
      lastStatus: null,
      lastError: null,
      nextCheckAt,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    this.db.insert(eventHooks).values(row).run();
    const dto = toEventHookDto(row);
    this.realtime.broadcast({ type: "event_hook.created", hook: dto });
    return dto;
  }

  update(id: string, input: EventHookUpdateRequest): EventHookDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const nowMs = now.getTime();
    const nextKind: EventHookKind =
      input.kind ?? (existing.kind === "script" ? "script" : "http");
    const rawNextUrl = input.url !== undefined ? input.url : existing.url;
    const rawNextScriptPath =
      input.scriptPath !== undefined ? input.scriptPath : existing.scriptPath;
    const rawNextScriptCommand =
      input.scriptCommand !== undefined
        ? input.scriptCommand
        : (existing.scriptCommand as EventHookScriptCommand | null);
    const target = resolveValidatedTarget({
      kind: nextKind,
      url: rawNextUrl,
      scriptPath: rawNextScriptPath,
      scriptCommand: rawNextScriptCommand,
    });
    const nextMethod = input.method ?? existing.method;
    const nextCron = (
      input.cronExpression ??
      input.schedule ??
      existing.cronExpression
    ).trim();
    let nextTimezone = existing.timezone;
    if (input.timezone !== undefined) {
      if (input.timezone === null) {
        nextTimezone = null;
      } else {
        validateTimezone(input.timezone);
        nextTimezone = input.timezone.trim();
      }
    }
    const nextCheckAt = computeNextRunAt(
      nextCron,
      now,
      resolveRoutineTimezone(nextTimezone, this.getOwnerTimezone()),
    );
    const nextThreadId = input.threadId?.trim() || existing.threadId;
    if (nextThreadId !== existing.threadId) this.ensureThreadExists(nextThreadId);
    const nextRegex =
      input.regexMatch !== undefined
        ? validateRegex(input.regexMatch)
        : existing.regexMatch;
    const nextEnabled = input.enabled ?? existing.enabled;
    const nextBody = input.body !== undefined ? input.body : existing.body;
    const headersChanged = input.headers !== undefined;
    const nextHeadersJson = headersChanged
      ? this.writeVaultHeaders(id, input.headers ?? null)
      : existing.headers;
    const targetChanged =
      nextKind !== existing.kind ||
      target.url !== existing.url ||
      target.scriptPath !== existing.scriptPath ||
      target.scriptCommand !== existing.scriptCommand;
    const reset = input.resetBaseline === true || targetChanged;
    const shouldClearBackoff =
      (!existing.enabled && nextEnabled) || input.resetBaseline === true;
    const shouldCleanScriptState =
      input.resetBaseline === true || target.scriptPath !== existing.scriptPath;
    const invalidatePendingApproval =
      existing.pendingApprovalId !== null &&
      (targetChanged ||
        nextMethod !== existing.method ||
        headersChanged ||
        nextBody !== existing.body ||
        !nextEnabled);
    const staleApprovalId = invalidatePendingApproval
      ? existing.pendingApprovalId
      : null;
    const opt = (val: string | null | undefined, cur: string | null) =>
      val !== undefined ? val?.trim() || null : cur;

    this.db
      .update(eventHooks)
      .set({
        name: input.name !== undefined ? input.name.trim() : existing.name,
        kind: nextKind,
        url: target.url,
        scriptPath: target.scriptPath,
        scriptCommand: target.scriptCommand,
        method: nextMethod,
        headers: nextHeadersJson,
        body: nextBody,
        cronExpression: nextCron,
        timezone: nextTimezone,
        extractMode: input.extractMode ?? existing.extractMode,
        itemsPath: opt(input.itemsPath, existing.itemsPath),
        idField: opt(input.idField, existing.idField),
        titleField: opt(input.titleField, existing.titleField),
        urlField: opt(input.urlField, existing.urlField),
        urlTemplate: opt(input.urlTemplate, existing.urlTemplate),
        summaryField: opt(input.summaryField, existing.summaryField),
        regexMatch: nextRegex,
        actionMode: input.actionMode ?? existing.actionMode,
        instruction:
          input.instruction !== undefined
            ? input.instruction.trim()
            : existing.instruction,
        threadId: nextThreadId,
        seedOnFirstRun: input.seedOnFirstRun ?? existing.seedOnFirstRun,
        disableAfterRun: input.disableAfterRun ?? existing.disableAfterRun,
        failureThreshold: input.failureThreshold ?? existing.failureThreshold,
        enabled: nextEnabled,
        pausedReason: nextEnabled ? null : existing.pausedReason ?? "owner",
        ...(shouldClearBackoff ? { backoffUntil: null } : {}),
        ...(invalidatePendingApproval ? { pendingApprovalId: null } : {}),
        ...(reset
          ? {
              baselineStatus: "unseeded",
              seenIds: "[]",
              lastDigest: null,
              lastSnapshot: null,
            }
          : {}),
        nextCheckAt,
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, id))
      .run();
    this.cancelPendingApproval(staleApprovalId);
    if (shouldCleanScriptState) {
      cleanupScriptHookStateFile(this.sandboxClient, id);
    }
    return this.broadcastUpdated(this.requireRow(id));
  }

  delete(id: string): void {
    const existing = this.requireRow(id);
    const pendingId = existing.pendingApprovalId;
    this.db.update(runs).set({ eventHookId: null }).where(eq(runs.eventHookId, id)).run();
    this.db.delete(eventHooks).where(eq(eventHooks.id, id)).run();
    this.vault.deleteSecret(VAULT_EVENT_HOOK_SCOPE, vaultHeadersName(id));
    this.cancelPendingApproval(pendingId);
    cleanupScriptHookStateFile(this.sandboxClient, id);
    this.realtime.broadcast({ type: "event_hook.deleted", hookId: id });
  }

  deleteAll(): void {
    const all = this.db.select().from(eventHooks).all();
    for (const row of all) {
      this.delete(row.id);
    }
  }

  enable(id: string): EventHookDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const nextCheckAt = computeNextRunAt(
      existing.cronExpression,
      now,
      this.effectiveTimezone(existing),
    );
    this.db
      .update(eventHooks)
      .set({
        enabled: true,
        consecutiveFailures: 0,
        pausedReason: null,
        backoffUntil: null,
        lastError: null,
        nextCheckAt,
        updatedAt: now.getTime(),
      })
      .where(eq(eventHooks.id, id))
      .run();
    return this.broadcastUpdated(this.requireRow(id));
  }

  pause(id: string, reason: EventHookPauseReason = "owner"): EventHookDto {
    const existing = this.requireRow(id);
    const pendingId = existing.pendingApprovalId;
    this.db
      .update(eventHooks)
      .set({
        enabled: false,
        pausedReason: reason,
        pendingApprovalId: null,
        updatedAt: this.nowMs(),
      })
      .where(eq(eventHooks.id, id))
      .run();
    this.cancelPendingApproval(pendingId);
    return this.broadcastUpdated(this.requireRow(id));
  }

  checkNow(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookCheckResponse> {
    return this.runner.checkNow(id, options);
  }

  dryRun(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookDryRunResponse> {
    return this.runner.dryRun(id, options);
  }

  async tick(now: Date = this.clock()): Promise<EventHookCheckResponse[]> {
    if (this.closed) return [];
    const nowMs = now.getTime();
    const due = this.db
      .select()
      .from(eventHooks)
      .where(and(eq(eventHooks.enabled, true), lte(eventHooks.nextCheckAt, nowMs)))
      .orderBy(asc(eventHooks.nextCheckAt), asc(eventHooks.createdAt))
      .all();
    const results: EventHookCheckResponse[] = [];
    for (const row of due) {
      if (this.closed) break;
      const fresh = this.getRow(row.id);
      if (
        !fresh ||
        !fresh.enabled ||
        fresh.nextCheckAt === null ||
        fresh.nextCheckAt > nowMs
      ) {
        continue;
      }
      if (fresh.backoffUntil !== null && fresh.backoffUntil > nowMs) {
        continue;
      }
      let nextCheckAt: number;
      try {
        nextCheckAt = computeNextRunAt(
          fresh.cronExpression,
          now,
          this.effectiveTimezone(fresh),
        );
      } catch {
        this.pause(fresh.id, "owner");
        continue;
      }
      this.db
        .update(eventHooks)
        .set({ nextCheckAt, updatedAt: nowMs })
        .where(eq(eventHooks.id, fresh.id))
        .run();
      if (fresh.pendingApprovalId) {
        const pending = this.sentinel.approvals.get(fresh.pendingApprovalId);
        if (
          pending &&
          pending.status === "pending" &&
          Date.parse(pending.expiresAt) > nowMs
        ) {
          continue;
        }
      }
      results.push(await this.runner.checkNow(fresh.id));
    }
    return results;
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.unsubscribeApproval();
  }
}
