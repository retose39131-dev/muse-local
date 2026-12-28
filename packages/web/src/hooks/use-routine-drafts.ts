import { useCallback, useMemo, useState } from "react";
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

  const createSetters = useMemo(
    () => ({
      setName: (value: string) => updateCreate("name", value),
      setScheduleType: (value: RoutineScheduleType) =>
        updateCreate("scheduleType", value),
      setCronExpression: (value: string) => updateCreate("cronExpression", value),
      setRunAt: (value: string) => updateCreate("runAt", value),
      setTimezone: (value: string) => updateCreate("timezone", value),
      setInstruction: (value: string) => updateCreate("instruction", value),
      setThreadId: (value: string) => updateCreate("threadId", value),
      setFailureThreshold: (value: string) =>
        updateCreate("failureThreshold", value),
    }),
    [updateCreate],
  );

  const editSetters = useMemo(
    () => ({
      setEditName: (value: string) => updateEdit("name", value),
      setEditScheduleType: (value: RoutineScheduleType) =>
        updateEdit("scheduleType", value),
      setEditCron: (value: string) => updateEdit("cronExpression", value),
      setEditRunAt: (value: string) => updateEdit("runAt", value),
      setEditTimezone: (value: string) => updateEdit("timezone", value),
      setEditInstruction: (value: string) => updateEdit("instruction", value),
      setEditThreadId: (value: string) => updateEdit("threadId", value),
      setEditThreshold: (value: string) => updateEdit("failureThreshold", value),
    }),
    [updateEdit],
  );

  const createBindings = {
    name: create.name,
    scheduleType: create.scheduleType,
    cronExpression: create.cronExpression,
    runAt: create.runAt,
    timezone: create.timezone,
    instruction: create.instruction,
    threadId: create.threadId,
    failureThreshold: create.failureThreshold,
    ...createSetters,
  };

  const editBindings = {
    editingId: edit.editingId,
    editName: edit.name,
    editScheduleType: edit.scheduleType,
    editCron: edit.cronExpression,
    editRunAt: edit.runAt,
    editTimezone: edit.timezone,
    editInstruction: edit.instruction,
    editThreadId: edit.threadId,
    editThreshold: edit.failureThreshold,
    ...editSetters,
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
