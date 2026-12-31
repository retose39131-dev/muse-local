import { desc, eq } from "drizzle-orm";
import type { EventHookDto, EventHookEventDto } from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { eventHookEvents, eventHooks, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  buildHookAction,
  buildHookHttpAction,
  toEventHookDto,
  toEventHookEventDto,
  type EventHookRow,
} from "./mapper.js";
import { toApprovedHookAction } from "./runner-approval.js";
import type { EventHookApprovedAction } from "./runner-contract.js";

export function getEventHookRow(
  db: MuseDatabase,
  id: string,
): EventHookRow | undefined {
  return db.select().from(eventHooks).where(eq(eventHooks.id, id)).get();
}

export function requireEventHookRow(
  db: MuseDatabase,
  id: string,
): EventHookRow {
  const row = getEventHookRow(db, id);
  if (!row) {
    throw new AppError(
      404,
      "EVENT_HOOK_NOT_FOUND",
      `Event Hook ${id} was not found`,
    );
  }
  return row;
}

export function assertEventHookThreadExists(
  db: MuseDatabase,
  orchestrator: ChatOrchestrator,
  threadId: string,
): void {
  orchestrator.ensureMainThread();
  const row = db
    .select({ id: threads.id })
    .from(threads)
    .where(eq(threads.id, threadId))
    .get();
  if (!row) {
    throw new AppError(
      404,
      "THREAD_NOT_FOUND",
      `Thread ${threadId} was not found`,
    );
  }
}

export function listEventHookDtos(db: MuseDatabase): EventHookDto[] {
  return db
    .select()
    .from(eventHooks)
    .orderBy(desc(eventHooks.createdAt), desc(eventHooks.id))
    .all()
    .map(toEventHookDto);
}

export function getEventHookDtoById(
  db: MuseDatabase,
  id: string,
): EventHookDto | null {
  const row = getEventHookRow(db, id);
  return row ? toEventHookDto(row) : null;
}

export function listEventHookEventDtos(
  db: MuseDatabase,
  hookId: string,
  limit = 50,
): EventHookEventDto[] {
  requireEventHookRow(db, hookId);
  const bounded = Math.min(Math.max(Math.trunc(limit), 1), 200);
  return db
    .select()
    .from(eventHookEvents)
    .where(eq(eventHookEvents.hookId, hookId))
    .orderBy(desc(eventHookEvents.createdAt), desc(eventHookEvents.id))
    .limit(bounded)
    .all()
    .map(toEventHookEventDto);
}

export function buildEventHookHttpActionById(
  db: MuseDatabase,
  id: string,
): SentinelAction {
  return buildHookHttpAction(requireEventHookRow(db, id));
}

export function buildEventHookActionById(
  db: MuseDatabase,
  id: string,
): SentinelAction {
  return buildHookAction(requireEventHookRow(db, id));
}

export function findApprovedEventHookAction(
  sentinel: SentinelService,
  runId: string | null | undefined,
  toolCallId: string | null | undefined,
): EventHookApprovedAction | undefined {
  if (!runId || !toolCallId) return undefined;
  const approval = sentinel.approvals
    .list({ runId })
    .find(
      (entry) =>
        entry.toolCallId === toolCallId &&
        (entry.status === "approved" || entry.status === "edited"),
    );
  if (!approval) return undefined;
  return toApprovedHookAction(approval);
}
