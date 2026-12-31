import { and, asc, eq, lte } from "drizzle-orm";
import type {
  EventHookCheckResponse,
  EventHookDto,
  EventHookPauseReason,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { eventHooks } from "../db/schema.js";
import {
  computeNextRunAt,
  resolveRoutineTimezone,
} from "../routines/routine-schedule-time.js";
import type { SentinelService } from "../sentinel/service.js";
import type { EventHookRow } from "./mapper.js";
import { requireEventHookRow } from "./service-queries.js";

function effectiveTimezone(
  row: Pick<EventHookRow, "timezone">,
  getOwnerTimezone: () => string,
): string {
  return resolveRoutineTimezone(row.timezone, getOwnerTimezone());
}

export function recoverEnabledEventHookSchedules(
  db: MuseDatabase,
  clock: () => Date,
  getOwnerTimezone: () => string,
): void {
  const now = clock();
  const nowMs = now.getTime();
  const enabled = db
    .select()
    .from(eventHooks)
    .where(eq(eventHooks.enabled, true))
    .all();
  for (const row of enabled) {
    try {
      const nextCheckAt = computeNextRunAt(
        row.cronExpression,
        now,
        effectiveTimezone(row, getOwnerTimezone),
      );
      if (row.nextCheckAt === null || row.nextCheckAt < nowMs) {
        db.update(eventHooks)
          .set({ nextCheckAt, updatedAt: nowMs })
          .where(eq(eventHooks.id, row.id))
          .run();
      }
    } catch {
      db.update(eventHooks)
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

export function rescheduleAllEventHooks(
  db: MuseDatabase,
  clock: () => Date,
  getOwnerTimezone: () => string,
  broadcastUpdated: (row: EventHookRow) => EventHookDto,
): EventHookDto[] {
  const now = clock();
  const nowMs = now.getTime();
  const rows = db.select().from(eventHooks).all();
  const updated: EventHookDto[] = [];
  for (const row of rows) {
    try {
      const nextCheckAt = computeNextRunAt(
        row.cronExpression,
        now,
        effectiveTimezone(row, getOwnerTimezone),
      );
      db.update(eventHooks)
        .set({ nextCheckAt, updatedAt: nowMs })
        .where(eq(eventHooks.id, row.id))
        .run();
    } catch {
      db.update(eventHooks)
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
    updated.push(broadcastUpdated(requireEventHookRow(db, row.id)));
  }
  return updated;
}

export interface EventHookTickContext {
  db: MuseDatabase;
  now: Date;
  isClosed: () => boolean;
  sentinel: SentinelService;
  checkNow: (id: string) => Promise<EventHookCheckResponse>;
  getRow: (id: string) => EventHookRow | undefined;
  effectiveTimezone: (row: Pick<EventHookRow, "timezone">) => string;
  pause: (id: string, reason: EventHookPauseReason) => void;
}

export async function tickDueEventHooks(
  context: EventHookTickContext,
): Promise<EventHookCheckResponse[]> {
  if (context.isClosed()) return [];
  const { db, now, sentinel } = context;
  const nowMs = now.getTime();
  const due = db
    .select()
    .from(eventHooks)
    .where(and(eq(eventHooks.enabled, true), lte(eventHooks.nextCheckAt, nowMs)))
    .orderBy(asc(eventHooks.nextCheckAt), asc(eventHooks.createdAt))
    .all();
  const results: EventHookCheckResponse[] = [];
  for (const row of due) {
    if (context.isClosed()) break;
    const fresh = context.getRow(row.id);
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
        context.effectiveTimezone(fresh),
      );
    } catch {
      context.pause(fresh.id, "owner");
      continue;
    }
    db.update(eventHooks)
      .set({ nextCheckAt, updatedAt: nowMs })
      .where(eq(eventHooks.id, fresh.id))
      .run();
    if (fresh.pendingApprovalId) {
      const pending = sentinel.approvals.get(fresh.pendingApprovalId);
      if (
        pending &&
        pending.status === "pending" &&
        Date.parse(pending.expiresAt) > nowMs
      ) {
        continue;
      }
    }
    results.push(await context.checkNow(fresh.id));
  }
  return results;
}
