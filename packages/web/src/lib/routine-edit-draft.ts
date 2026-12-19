const STORAGE_KEY = "muse.routine.editDraft";
const EDIT_EVENT = "muse:routine-edit-draft";

/** Queue a Routine id so the Routines editor opens prefilled after navigation. */
export function queueRoutineEditDraft(routineId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, routineId);
  } catch {
    // Storage may be unavailable in hardened browser contexts.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EDIT_EVENT));
  }
}

export function peekRoutineEditDraft(): string | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function clearRoutineEditDraft(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be unavailable in hardened browser contexts.
  }
}

/** Consume a queued Routine edit draft once. */
export function consumeRoutineEditDraft(): string | null {
  const value = peekRoutineEditDraft();
  clearRoutineEditDraft();
  return value;
}

export function onRoutineEditDraft(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => listener();
  window.addEventListener(EDIT_EVENT, handler);
  return () => window.removeEventListener(EDIT_EVENT, handler);
}
