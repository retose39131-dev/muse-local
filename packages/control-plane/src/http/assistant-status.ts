import type { AssistantStatusResponse } from "@muse/shared";
import type { AssistantService } from "../assistant/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { SentinelService } from "../sentinel/service.js";

export interface AssistantStatusDeps {
  assistant: AssistantService;
  chat: ChatOrchestrator;
  sentinel: SentinelService;
}

export function buildAssistantStatus(
  deps: AssistantStatusDeps,
): AssistantStatusResponse {
  return deps.assistant.getStatusResponse({
    activeRuns: deps.chat.listActiveRunSummaries(),
    pendingApprovals: deps.sentinel.listApprovals({ status: "pending" }).length,
  });
}
