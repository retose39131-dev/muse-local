import type {
  EventHookDetectedItem,
  EventHookDto,
  EventHookEventKind,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import type { EventHookRow } from "./mapper.js";

export interface EventHookApprovedAction
  extends Pick<SentinelAction, "target" | "method" | "path"> {
  scriptCommand?: string | null;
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

export interface EventHookEventInput {
  hookId: string;
  kind: EventHookEventKind;
  newItemCount?: number;
  items?: readonly EventHookDetectedItem[];
  runId?: string | null;
  summary?: string | null;
}
