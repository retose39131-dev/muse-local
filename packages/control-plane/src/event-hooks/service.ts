import { eq } from "drizzle-orm";
import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  DEFAULT_OWNER_TIMEZONE,
  type EventHookCheckResponse,
  type EventHookCreateRequest,
  type EventHookDryRunResponse,
  type EventHookDto,
  type EventHookEventDto,
  type EventHookPauseReason,
  type EventHookUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { eventHooks } from "../db/schema.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { resolveRoutineTimezone } from "../routines/routine-schedule-time.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import type { Vault } from "../vault/vault.js";
import { toEventHookDto, type EventHookRow } from "./mapper.js";
import {
  EventHookRunner,
  type EventHookApprovedAction,
  type EventHookCheckOptions,
} from "./runner.js";
import { cleanupScriptHookStateFile } from "./script-runner.js";
import {
  readEventHookVaultHeaders,
  writeEventHookVaultHeaders,
} from "./service-headers.js";
import {
  cancelPendingEventHookApproval,
  deleteAllEventHooks,
  deleteEventHook,
  enableEventHook,
  pauseEventHook,
  type EventHookLifecycleDeps,
} from "./service-lifecycle.js";
import {
  buildEventHookCreateRow,
  buildEventHookUpdateDraft,
} from "./service-normalize.js";
import {
  assertEventHookThreadExists,
  buildEventHookActionById,
  buildEventHookHttpActionById,
  findApprovedEventHookAction,
  getEventHookDtoById,
  getEventHookRow,
  listEventHookDtos,
  listEventHookEventDtos,
  requireEventHookRow,
} from "./service-queries.js";
import {
  recoverEnabledEventHookSchedules,
  rescheduleAllEventHooks,
  tickDueEventHooks,
} from "./service-schedules.js";

export {
  toApprovedHookAction,
  type EventHookApprovedAction,
  type EventHookCheckOptions,
} from "./runner.js";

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
      readHookHeaders: (hookId) =>
        readEventHookVaultHeaders(this.vault, hookId),
      approvalTimeoutMs:
        options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS,
      getRow: (id) => getEventHookRow(this.db, id),
      requireRow: (id) => requireEventHookRow(this.db, id),
      broadcastUpdated: (row) => this.broadcastUpdated(row),
      isClosed: () => this.closed,
    });
    recoverEnabledEventHookSchedules(
      this.db,
      this.clock,
      this.getOwnerTimezone,
    );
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

  private lifecycleDeps(): EventHookLifecycleDeps {
    return {
      db: this.db,
      vault: this.vault,
      sentinel: this.sentinel,
      realtime: this.realtime,
      sandboxClient: this.sandboxClient,
      clock: this.clock,
      getOwnerTimezone: this.getOwnerTimezone,
      broadcastUpdated: (row) => this.broadcastUpdated(row),
    };
  }

  private broadcastUpdated(row: EventHookRow): EventHookDto {
    const hook = toEventHookDto(row);
    this.realtime.broadcast({ type: "event_hook.updated", hook });
    return hook;
  }

  rescheduleAll(): EventHookDto[] {
    return rescheduleAllEventHooks(
      this.db,
      this.clock,
      this.getOwnerTimezone,
      (row) => this.broadcastUpdated(row),
    );
  }

  list(): EventHookDto[] {
    return listEventHookDtos(this.db);
  }

  get(id: string): EventHookDto | null {
    return getEventHookDtoById(this.db, id);
  }

  listEvents(hookId: string, limit = 50): EventHookEventDto[] {
    return listEventHookEventDtos(this.db, hookId, limit);
  }

  buildHttpActionById(id: string): SentinelAction {
    return buildEventHookHttpActionById(this.db, id);
  }

  buildActionById(id: string): SentinelAction {
    return buildEventHookActionById(this.db, id);
  }

  findApprovedActionForToolCall(
    runId: string | null | undefined,
    toolCallId: string | null | undefined,
  ): EventHookApprovedAction | undefined {
    return findApprovedEventHookAction(this.sentinel, runId, toolCallId);
  }

  create(input: EventHookCreateRequest): EventHookDto {
    const row = buildEventHookCreateRow(input, {
      now: this.clock(),
      ownerTimezone: this.getOwnerTimezone,
      assertThreadExists: (threadId) =>
        assertEventHookThreadExists(this.db, this.orchestrator, threadId),
      writeHeaders: (hookId, headers) =>
        writeEventHookVaultHeaders(this.vault, hookId, headers),
    });
    this.db.insert(eventHooks).values(row).run();
    const dto = toEventHookDto(row);
    this.realtime.broadcast({ type: "event_hook.created", hook: dto });
    return dto;
  }

  update(id: string, input: EventHookUpdateRequest): EventHookDto {
    const existing = requireEventHookRow(this.db, id);
    const draft = buildEventHookUpdateDraft(existing, input, {
      id,
      now: this.clock(),
      ownerTimezone: this.getOwnerTimezone,
      assertThreadExists: (threadId) =>
        assertEventHookThreadExists(this.db, this.orchestrator, threadId),
      writeHeaders: (hookId, headers) =>
        writeEventHookVaultHeaders(this.vault, hookId, headers),
    });
    this.db
      .update(eventHooks)
      .set(draft.values)
      .where(eq(eventHooks.id, id))
      .run();
    cancelPendingEventHookApproval(
      this.sentinel,
      this.realtime,
      draft.staleApprovalId,
      this.clock().getTime(),
    );
    if (draft.shouldCleanScriptState) {
      cleanupScriptHookStateFile(this.sandboxClient, id);
    }
    return this.broadcastUpdated(requireEventHookRow(this.db, id));
  }

  delete(id: string): void {
    deleteEventHook(this.lifecycleDeps(), id);
  }

  deleteAll(): void {
    deleteAllEventHooks(this.lifecycleDeps());
  }

  enable(id: string): EventHookDto {
    return enableEventHook(this.lifecycleDeps(), id);
  }

  pause(id: string, reason: EventHookPauseReason = "owner"): EventHookDto {
    return pauseEventHook(this.lifecycleDeps(), id, reason);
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

  tick(now: Date = this.clock()): Promise<EventHookCheckResponse[]> {
    return tickDueEventHooks({
      db: this.db,
      now,
      isClosed: () => this.closed,
      sentinel: this.sentinel,
      checkNow: (id) => this.runner.checkNow(id),
      getRow: (id) => getEventHookRow(this.db, id),
      effectiveTimezone: (row) =>
        resolveRoutineTimezone(row.timezone, this.getOwnerTimezone()),
      pause: (id, reason) => {
        pauseEventHook(this.lifecycleDeps(), id, reason);
      },
    });
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.unsubscribeApproval();
  }
}
