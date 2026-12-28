import type {
  ActivityDto,
  RoutineDto,
  RunDto,
  RunStepDto,
  SubagentDto,
} from "@muse/shared";
import {
  statusPhraseForStep,
  statusPhraseForSubagent,
} from "../lib/activity-status";
import { useRealtimeEvents } from "./use-realtime-events";

export interface DrawerRealtimeHandlers {
  onApprovalChanged: () => void;
  onSystemFileUpdated: (path: string | null) => void;
  onRoutineCreated: (routine: RoutineDto) => void;
  onRoutineUpdated: (routine: RoutineDto) => void;
  onRoutineDeleted: (routineId: string) => void;
  onActivityUpdated: (activity: ActivityDto) => void;
  onRunUpdated: (run: RunDto) => void;
  onStatusPhrase: (runId: string | null, phrase: string | null) => void;
}

const DRAWER_REALTIME_EVENTS = [
  "system_file.updated",
  "routine.created",
  "routine.updated",
  "routine.deleted",
  "run.updated",
  "run.subagent",
  "run.step",
  "activity.updated",
  "approval.created",
  "approval.updated",
] as const;

export function useDrawerRealtime(handlers: DrawerRealtimeHandlers): void {
  useRealtimeEvents(DRAWER_REALTIME_EVENTS, (event) => {
    if (
      event.type === "approval.created" ||
      event.type === "approval.updated"
    ) {
      handlers.onApprovalChanged();
      return;
    }
    if (event.type === "system_file.updated") {
      handlers.onSystemFileUpdated(
        typeof event.path === "string" ? event.path : null,
      );
      return;
    }
    if (event.type === "routine.created" && event.routine) {
      handlers.onRoutineCreated(event.routine as RoutineDto);
      return;
    }
    if (event.type === "routine.updated" && event.routine) {
      handlers.onRoutineUpdated(event.routine as RoutineDto);
      return;
    }
    if (
      event.type === "routine.deleted" &&
      typeof event.routineId === "string"
    ) {
      handlers.onRoutineDeleted(event.routineId);
      return;
    }
    if (event.type === "activity.updated" && event.activity) {
      handlers.onActivityUpdated(event.activity as ActivityDto);
      return;
    }
    if (event.type === "run.updated" && event.run) {
      handlers.onRunUpdated(event.run as RunDto);
      return;
    }
    if (event.type === "run.subagent" && event.subagent) {
      const subagent = event.subagent as unknown as SubagentDto;
      const runId = typeof event.runId === "string" ? event.runId : null;
      handlers.onStatusPhrase(runId, statusPhraseForSubagent(subagent));
      return;
    }
    if (event.type === "run.step" && event.step) {
      const runId = typeof event.runId === "string" ? event.runId : null;
      const step = event.step as unknown as RunStepDto;
      handlers.onStatusPhrase(runId, statusPhraseForStep(step));
    }
  });
}
