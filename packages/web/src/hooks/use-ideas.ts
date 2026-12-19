import { useCallback, useEffect, useState } from "react";
import type { IdeaDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useRealtimeEvents } from "./use-realtime-events";

export function useIdeas() {
  const [ideas, setIdeas] = useState<IdeaDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.ideas();
      setIdeas(result.ideas);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(
    ["idea.created", "idea.updated", "idea.deleted"],
    () => {
      void load();
    },
  );

  const startIdea = useCallback(async (idea: IdeaDto) => {
    setBusyId(idea.id);
    try {
      await api.updateIdea(idea.id, { status: "started" });
      setIdeas((current) => current.filter((item) => item.id !== idea.id));
      setError(null);
      return idea.prompt || idea.title;
    } catch (caught) {
      setError(errorMessage(caught));
      return null;
    } finally {
      setBusyId(null);
    }
  }, []);

  const dismissIdea = useCallback(async (idea: IdeaDto) => {
    setBusyId(idea.id);
    try {
      await api.updateIdea(idea.id, { status: "dismissed" });
      setIdeas((current) => current.filter((item) => item.id !== idea.id));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }, []);

  const generate = useCallback(
    async (options: { focus?: string; category?: string } = {}) => {
      setGenerating(true);
      try {
        await api.generateIdeas({
          count: 2,
          ...(options.focus ? { focus: options.focus } : {}),
          ...(options.category ? { category: options.category } : {}),
        });
        await load();
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setGenerating(false);
      }
    },
    [load],
  );

  return {
    ideas,
    loading,
    busyId,
    generating,
    error,
    load,
    startIdea,
    dismissIdea,
    generate,
  };
}
