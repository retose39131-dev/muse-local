import { useCallback, useEffect, useState } from "react";
import type { ActivityDto, RoutineDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

const PROMPT_KEY = "muse.feed.prompt";
const DEFAULT_PROMPT =
  "Make me a feed about my interests. Keep the tone clear and direct. Ensure that it is quick to skim. Try to avoid clickbait.";

function readPrompt(): string {
  if (typeof window === "undefined") return DEFAULT_PROMPT;
  try {
    return window.localStorage.getItem(PROMPT_KEY) || DEFAULT_PROMPT;
  } catch {
    return DEFAULT_PROMPT;
  }
}

export function useFeed() {
  const [prompt, setPrompt] = useState(readPrompt);
  const [promptDraft, setPromptDraft] = useState(prompt);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [activityResult, routineResult] = await Promise.all([
        api.activities({ limit: 20 }),
        api.routines(),
      ]);
      setActivities(
        activityResult.groups.flatMap((group) => group.activities),
      );
      setRoutines(routineResult.routines);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savePrompt = useCallback(() => {
    const next = promptDraft.trim() || DEFAULT_PROMPT;
    setPrompt(next);
    setPromptDraft(next);
    setEditingPrompt(false);
    try {
      window.localStorage.setItem(PROMPT_KEY, next);
    } catch {
      // Storage is best effort.
    }
    setAcknowledged(false);
  }, [promptDraft]);

  const cancelPromptEdit = useCallback(() => {
    setPromptDraft(prompt);
    setEditingPrompt(false);
  }, [prompt]);

  return {
    prompt,
    promptDraft,
    setPromptDraft,
    editingPrompt,
    setEditingPrompt,
    cancelPromptEdit,
    acknowledged,
    setAcknowledged,
    activities,
    routines,
    error,
    load,
    savePrompt,
  };
}
