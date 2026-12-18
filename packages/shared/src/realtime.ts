import type { BrowserStateDto } from "./browser.js";
import type { ChatMessageDto, RunDto, RunStepDto, ThreadDto } from "./chat.js";
import type { ApprovalDto } from "./sentinel.js";
import type { ArtifactDto } from "./artifacts.js";
import type { RoutineDto } from "./routines.js";
import type { SubagentDto } from "./activities.js";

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
      type: "run.updated";
      threadId: string;
      run: RunDto;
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
      type: "artifact.deleted";
      threadId: string | null;
      artifactId: string;
    }
  | { type: "routine.created"; routine: RoutineDto }
  | { type: "routine.updated"; routine: RoutineDto }
  | { type: "routine.deleted"; routineId: string };

export type RealtimeClientEvent = { type: "ping" };

export type RealtimeServerMessage =
  | RealtimeServerEvent
  | { type: "pong" };
