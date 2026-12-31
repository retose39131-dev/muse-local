import type { BrowserStateDto } from "./browser.js";
import type {
  ChatMessageDto,
  MessageReactionDto,
  RunDto,
  RunStepDto,
  ThreadDto,
} from "./chat.js";
import type { ApprovalDto } from "./sentinel.js";
import type { ArtifactDto } from "./artifacts.js";
import type { ChatWidgetDto, SpaceActionCaller } from "./spaces.js";
import type { RoutineDto } from "./routines.js";
import type { EventHookDto, EventHookEventDto } from "./event-hooks.js";
import type { ActivityDto, SubagentDto } from "./activities.js";
import type { BackgroundSubagentDto } from "./subagents.js";
import type { GoalDto } from "./goals.js";
import type { FeedPostDto } from "./feed.js";
import type { IdeaDto } from "./ideas.js";
import type { MemoryDto } from "./memory.js";
import type { ApiAccessRequestDto } from "./api-access.js";
import type { ForgetPlanDto } from "./forget.js";
import type { SelfImprovementRunDto } from "./self-improvement.js";

export type RealtimeServerEvent =
  | { type: "connected"; threadId: string }
  | {
      type: "thread.message.created";
      threadId: string;
      runId: string | null;
      message: ChatMessageDto;
    }
  | {
      type: "thread.message.delta";
      threadId: string;
      runId: string;
      messageId: number;
      delta: string;
    }
  | {
      type: "thread.message.updated";
      threadId: string;
      message: ChatMessageDto;
    }
  | {
      type: "thread.message.deleted";
      threadId: string;
      messageId: number;
    }
  | {
      type: "thread.cleared";
      threadId: string;
      clearedAfterMessageId: number;
      clearedAt: string;
    }
  | {
      type: "message.reaction.updated";
      threadId: string;
      messageId: number;
      reactions: MessageReactionDto[];
    }
  | {
      type: "run.updated";
      threadId: string;
      run: RunDto;
    }
  | {
      type: "activity.updated";
      threadId: string;
      activity: ActivityDto;
    }
  | {
      type: "run.step";
      threadId: string;
      runId: string;
      step: RunStepDto;
    }
  | {
      type: "run.subagent";
      threadId: string;
      runId: string;
      subagent: SubagentDto;
    }
  | {
      type: "background_subagent.updated";
      threadId: string;
      subagent: BackgroundSubagentDto;
    }
  | {
      type: "approval.created";
      threadId: string | null;
      runId: string | null;
      approval: ApprovalDto;
    }
  | {
      type: "approval.updated";
      threadId: string | null;
      runId: string | null;
      approval: ApprovalDto;
    }
  | { type: "thread.created"; thread: ThreadDto }
  | { type: "thread.updated"; thread: ThreadDto }
  | { type: "thread.deleted"; threadId: string }
  | {
      type: "browser.updated";
      threadId: string | null;
      browser: BrowserStateDto;
    }
  | {
      type: "artifact.published";
      threadId: string | null;
      artifact: ArtifactDto;
    }
  | {
      type: "artifact.updated";
      threadId: string | null;
      artifact: ArtifactDto;
    }
  | {
      type: "artifact.deleted";
      threadId: string | null;
      artifactId: string;
    }
  | {
      type: "space.action.invoked";
      artifactId: string;
      action: string;
      caller: SpaceActionCaller;
      invocationId: string;
      input: Record<string, unknown>;
      result: unknown;
      state?: Record<string, unknown>;
      invokedAt: string;
    }
  | {
      type: "space.state.updated";
      artifactId: string;
      state: Record<string, unknown>;
      updatedAt: string;
    }
  | {
      type: "widget.created";
      threadId: string;
      widget: ChatWidgetDto;
    }
  | {
      type: "widget.deleted";
      threadId: string;
      widgetId: string;
    }
  | { type: "routine.created"; routine: RoutineDto }
  | { type: "routine.updated"; routine: RoutineDto }
  | { type: "routine.deleted"; routineId: string }
  | { type: "event_hook.created"; hook: EventHookDto }
  | { type: "event_hook.updated"; hook: EventHookDto }
  | { type: "event_hook.deleted"; hookId: string }
  | { type: "event_hook.triggered"; hook: EventHookDto; event: EventHookEventDto }
  | { type: "goal.created"; goal: GoalDto }
  | { type: "goal.updated"; goal: GoalDto }
  | { type: "goal.deleted"; goalId: string }
  | { type: "feed.created"; post: FeedPostDto }
  | { type: "feed.updated"; post: FeedPostDto }
  | { type: "feed.deleted"; postId: string }
  | { type: "idea.created"; idea: IdeaDto }
  | { type: "idea.updated"; idea: IdeaDto }
  | { type: "idea.deleted"; ideaId: string }
  | {
      type: "memory.updated";
      action: "created" | "updated" | "deleted";
      memory: MemoryDto | null;
      memoryId: number | null;
    }
  | {
      type: "system_file.updated";
      path: string;
      name: string;
      updatedAt: string;
      isCore: boolean;
    }
  | {
      type: "api_access_request.updated";
      request: ApiAccessRequestDto;
    }
  | {
      type: "forget_plan.updated";
      plan: ForgetPlanDto;
    }
  | {
      type: "self_improvement.updated";
      run: SelfImprovementRunDto;
    };

export type RealtimeClientEvent = { type: "ping" };

export type RealtimeServerMessage =
  | RealtimeServerEvent
  | { type: "pong" };
