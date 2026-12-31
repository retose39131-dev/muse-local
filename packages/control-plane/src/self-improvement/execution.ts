import type { SelfImprovementTaskKind } from "@muse/shared";
import {
  runFeedIdeasCurationLoop,
  runMemoryConsolidationLoop,
  runPeopleDossiersLoop,
  runSkillReviewLoop,
  type SelfImprovementLoopDeps,
} from "./loops.js";

export interface LinkedAbortController {
  controller: AbortController;
  detach: () => void;
}

export function linkAbortController(signal?: AbortSignal): LinkedAbortController {
  const controller = new AbortController();
  if (!signal) return { controller, detach: () => {} };
  if (signal.aborted) {
    controller.abort(signal.reason);
    return { controller, detach: () => {} };
  }
  const onAbort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  return {
    controller,
    detach: () => signal.removeEventListener("abort", onAbort),
  };
}

export function assertNotAborted(controller: AbortController): void {
  if (!controller.signal.aborted) return;
  const abortErr = new Error("The operation was aborted");
  abortErr.name = "AbortError";
  throw abortErr;
}

export async function executeSelfImprovementTask(
  task: SelfImprovementTaskKind,
  deps: SelfImprovementLoopDeps,
  clock: () => Date,
  signal?: AbortSignal,
): Promise<unknown> {
  if (task === "memory_consolidation") {
    return runMemoryConsolidationLoop({
      memory: deps.memory,
      systemFiles: deps.systemFiles,
      signal,
    });
  }
  if (task === "people_dossiers") {
    return runPeopleDossiersLoop({
      memory: deps.memory,
      sandboxClient: deps.sandboxClient,
      clock,
      signal,
    });
  }
  if (task === "feed_ideas_curation") {
    return runFeedIdeasCurationLoop({
      usage: deps.usage,
      models: deps.models,
      ideas: deps.ideas,
      regenerateFeed: deps.regenerateFeed,
      clock,
      signal,
    });
  }
  return runSkillReviewLoop({ skills: deps.skills, signal });
}
