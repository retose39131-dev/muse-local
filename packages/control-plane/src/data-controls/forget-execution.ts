import { and, eq } from "drizzle-orm";
import {
  MAIN_THREAD_ID,
  type ForgetDomain,
  type ForgetDomainCounts,
  type ForgetPlanDto,
  type ForgetTargetItem,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts,
  eventHooks,
  messages,
  routines,
  runs,
  systemFiles,
  threads,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { EventHookService } from "../event-hooks/service.js";
import type { FeedService } from "../feed/service.js";
import type { GoalService } from "../goals/service.js";
import type { IdeasService } from "../ideas/service.js";
import type { MemoryService } from "../memory/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { RoutineService } from "../routines/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { ForgetResultPayload } from "./forget-dto.js";
import {
  isCoreSystemFilePath,
  isEligibleSandboxSystemFilePath,
} from "./forget-paths.js";

const EXECUTION_ORDER: readonly ForgetDomain[] = [
  "artifacts",
  "event_hooks",
  "routines",
  "goals",
  "feed",
  "ideas",
  "memories",
  "system_files",
  "messages",
  "threads",
];

export interface ForgetExecutionDeps {
  db: MuseDatabase;
  memory: Pick<MemoryService, "delete">;
  goals: Pick<GoalService, "delete">;
  feed: Pick<FeedService, "delete">;
  ideas: Pick<IdeasService, "delete">;
  routines: Pick<RoutineService, "delete">;
  eventHooks?: Pick<EventHookService, "delete">;
  artifacts: Pick<ArtifactService, "delete">;
  sandboxClient?: SandboxClientLike;
  chat?: Pick<ChatOrchestrator, "deleteThread"> &
    Partial<Pick<ChatOrchestrator, "deleteMessage">>;
  realtime?: Pick<RealtimeHub, "broadcast">;
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof AppError && error.status === 404;
}

function deleteIgnoringNotFound(action: () => void): boolean {
  try {
    action();
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

function isSandboxNotFoundError(error: unknown): boolean {
  if (isNotFoundError(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const status =
    "status" in error ? (error as { status?: unknown }).status : undefined;
  const code =
    "code" in error ? (error as { code?: unknown }).code : undefined;
  return (
    status === 404 ||
    code === "NOT_FOUND" ||
    code === "ENOENT" ||
    code === "SANDBOX_NOT_CONFIGURED"
  );
}

async function deleteForgetTarget(
  deps: ForgetExecutionDeps,
  target: ForgetTargetItem,
): Promise<boolean> {
  switch (target.domain) {
    case "artifacts":
      try {
        await deps.artifacts.delete(target.id);
        return true;
      } catch (error) {
        if (isNotFoundError(error)) return false;
        if (error instanceof AppError && error.code === "SANDBOX_NOT_CONFIGURED") {
          return (
            deps.db
              .delete(artifacts)
              .where(eq(artifacts.id, target.id))
              .run().changes > 0
          );
        }
        throw error;
      }
    case "event_hooks":
      if (deps.eventHooks) {
        return deleteIgnoringNotFound(() => deps.eventHooks!.delete(target.id));
      }
      deps.db
        .update(runs)
        .set({ eventHookId: null })
        .where(eq(runs.eventHookId, target.id))
        .run();
      return (
        deps.db
          .delete(eventHooks)
          .where(eq(eventHooks.id, target.id))
          .run().changes > 0
      );
    case "routines":
      return deleteIgnoringNotFound(() => deps.routines.delete(target.id));
    case "goals":
      return deleteIgnoringNotFound(() => deps.goals.delete(target.id));
    case "feed":
      return deleteIgnoringNotFound(() => deps.feed.delete(target.id));
    case "ideas":
      return deleteIgnoringNotFound(() => deps.ideas.delete(target.id));
    case "memories": {
      const memoryId = Number(target.id);
      return Number.isInteger(memoryId) && memoryId > 0
        ? deleteIgnoringNotFound(() => deps.memory.delete(memoryId))
        : false;
    }
    case "system_files": {
      // Re-verify core System File boundary immediately before deleting.
      if (isCoreSystemFilePath(target.id)) return false;
      const dbDeleted =
        deps.db
          .delete(systemFiles)
          .where(eq(systemFiles.path, target.id))
          .run().changes > 0;
      let sandboxDeleted = false;
      if (
        deps.sandboxClient?.isConfigured() &&
        deps.sandboxClient.deleteFile &&
        isEligibleSandboxSystemFilePath(target.id)
      ) {
        try {
          const res = await deps.sandboxClient.deleteFile(target.id);
          sandboxDeleted = res.deleted !== false;
        } catch (error) {
          if (!isSandboxNotFoundError(error)) throw error;
        }
      }
      return dbDeleted || sandboxDeleted;
    }
    case "messages": {
      const msgId = Number(target.id);
      if (!Number.isInteger(msgId) || msgId <= 0) return false;
      const existing = deps.db
        .select({
          id: messages.id,
          threadId: messages.threadId,
          status: messages.status,
        })
        .from(messages)
        .where(eq(messages.id, msgId))
        .get();
      if (!existing || existing.status === "streaming") return false;
      if (deps.chat?.deleteMessage) {
        try {
          deps.chat.deleteMessage(existing.threadId, msgId);
          return true;
        } catch (error) {
          if (
            isNotFoundError(error) ||
            (error instanceof AppError && error.code === "MESSAGE_STREAMING")
          ) {
            return false;
          }
          throw error;
        }
      }
      deps.db
        .update(messages)
        .set({ replyToMessageId: null })
        .where(eq(messages.replyToMessageId, msgId))
        .run();
      const deleted =
        deps.db.delete(messages).where(eq(messages.id, msgId)).run().changes >
        0;
      if (deleted) {
        deps.realtime?.broadcast({
          type: "thread.message.deleted",
          threadId: existing.threadId,
          messageId: msgId,
        });
      }
      return deleted;
    }
    case "threads": {
      // Re-verify Main Chat boundary immediately before deleting.
      if (target.id === MAIN_THREAD_ID) return false;
      if (deps.chat?.deleteThread) {
        try {
          deps.chat.deleteThread(target.id);
          return true;
        } catch (error) {
          if (
            isNotFoundError(error) ||
            (error instanceof AppError &&
              error.code === "MAIN_THREAD_IMMUTABLE")
          ) {
            return false;
          }
          throw error;
        }
      }
      const deleted =
        deps.db
          .delete(threads)
          .where(and(eq(threads.id, target.id), eq(threads.kind, "side")))
          .run().changes > 0;
      if (deleted) {
        deps.realtime?.broadcast({
          type: "thread.deleted",
          threadId: target.id,
        });
      }
      return deleted;
    }
  }
}

export async function executeForgetPlanCleanup(
  deps: ForgetExecutionDeps,
  plan: ForgetPlanDto,
  persistPartial: (payload: ForgetResultPayload) => void,
): Promise<ForgetResultPayload> {
  const byDomain = new Map<ForgetDomain, ForgetTargetItem[]>();
  for (const target of plan.targets) {
    const bucket = byDomain.get(target.domain);
    if (bucket) bucket.push(target);
    else byDomain.set(target.domain, [target]);
  }

  const deletedCounts: Partial<ForgetDomainCounts> = {};
  for (const domain of plan.domains) {
    deletedCounts[domain] = plan.deletedCounts?.[domain] ?? 0;
  }
  let totalDeleted = plan.totalDeleted ?? 0;

  try {
    for (const domain of EXECUTION_ORDER) {
      const domainTargets = byDomain.get(domain);
      if (!domainTargets?.length) continue;
      const seen = new Set<string>();
      for (const target of domainTargets) {
        if (seen.has(target.id)) continue;
        seen.add(target.id);
        if (await deleteForgetTarget(deps, target)) {
          deletedCounts[domain] = (deletedCounts[domain] ?? 0) + 1;
          totalDeleted += 1;
        }
      }
    }
  } catch (error) {
    if (totalDeleted > 0) {
      persistPartial({ deletedCounts, totalDeleted });
    }
    throw error;
  }

  return { deletedCounts, totalDeleted };
}
