import { useCallback, useState } from "react";
import type {
  RoutineDto,
  RoutineScheduleType,
} from "@muse/shared";
import {
  emptyRoutineDraft,
  routineToEditDraft,
  type RoutineDraft,
} from "../lib/routine-draft";

export interface RoutineEditState extends RoutineDraft {
  editingId: string | null;
}

function initialEditState(): RoutineEditState {
  return {
    editingId: null,
    ...emptyRoutineDraft(),
    cronExpression: "",
  };
}

export function useRoutineDrafts() {
  const [create, setCreate] = useState<RoutineDraft>(emptyRoutineDraft);
  const [edit, setEdit] = useState<RoutineEditState>(initialEditState);

  const updateCreate = useCallback(
    <K extends keyof RoutineDraft>(key: K, value: RoutineDraft[K]) => {
      setCreate((current) => ({ ...current, [key]: value }));
    },
    [],
  );
  const updateEdit = useCallback(
    <K extends keyof RoutineDraft>(key: K, value: RoutineDraft[K]) => {
      setEdit((current) => ({ ...current, [key]: value }));
    },
    [],
  );

  const resetCreate = useCallback(() => setCreate(emptyRoutineDraft()), []);
  const beginEdit = useCallback(
    (routine: RoutineDto, ownerTimezone: string) => {
      setEdit({
        editingId: routine.id,
        ...routineToEditDraft(routine, ownerTimezone),
      });
    },
    [],
  );
  const cancelEdit = useCallback(() => setEdit(initialEditState()), []);

  const createBindings = {
    name: create.name,
    setName: (value: string) => updateCreate("name", value),
    scheduleType: create.scheduleType,
    setScheduleType: (value: RoutineScheduleType) =>
      updateCreate("scheduleType", value),
    cronExpression: create.cronExpression,
    setCronExpression: (value: string) =>
      updateCreate("cronExpression", value),
    runAt: create.runAt,
    setRunAt: (value: string) => updateCreate("runAt", value),
    timezone: create.timezone,
    setTimezone: (value: string) => updateCreate("timezone", value),
    instruction: create.instruction,
    setInstruction: (value: string) => updateCreate("instruction", value),
    threadId: create.threadId,
    setThreadId: (value: string) => updateCreate("threadId", value),
    failureThreshold: create.failureThreshold,
    setFailureThreshold: (value: string) =>
      updateCreate("failureThreshold", value),
  };

  const editBindings = {
    editingId: edit.editingId,
    editName: edit.name,
    setEditName: (value: string) => updateEdit("name", value),
    editScheduleType: edit.scheduleType,
    setEditScheduleType: (value: RoutineScheduleType) =>
      updateEdit("scheduleType", value),
    editCron: edit.cronExpression,
    setEditCron: (value: string) => updateEdit("cronExpression", value),
    editRunAt: edit.runAt,
    setEditRunAt: (value: string) => updateEdit("runAt", value),
    editTimezone: edit.timezone,
    setEditTimezone: (value: string) => updateEdit("timezone", value),
    editInstruction: edit.instruction,
    setEditInstruction: (value: string) => updateEdit("instruction", value),
    editThreadId: edit.threadId,
    setEditThreadId: (value: string) => updateEdit("threadId", value),
    editThreshold: edit.failureThreshold,
    setEditThreshold: (value: string) =>
      updateEdit("failureThreshold", value),
  };

  return {
    create,
    edit,
    resetCreate,
    beginEdit,
    cancelEdit,
    createBindings,
    editBindings,
  };
}
