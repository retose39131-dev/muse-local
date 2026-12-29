import { useCallback, useEffect, useRef, useState } from "react";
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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const removedIdsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const generatingRef = useRef(false);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.ideas();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      const serverIds = new Set(result.ideas.map((item) => item.id));
      for (const removedId of removedIdsRef.current) {
        if (!serverIds.has(removedId)) {
          removedIdsRef.current.delete(removedId);
        }
      }
      setIdeas(
        result.ideas.filter((item) => !removedIdsRef.current.has(item.id)),
      );
      setError(null);
    } catch (caught) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  useRealtimeEvents(
    ["idea.created", "idea.updated", "idea.deleted"],
    () => {
      if (!mountedRef.current) return;
      void load();
    },
  );

  const startIdea = useCallback(async (idea: IdeaDto) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusyId(idea.id);
    try {
      await api.updateIdea(idea.id, { status: "started" });
      if (!mountedRef.current) return null;
      removedIdsRef.current.add(idea.id);
      setLoading(false);
      setIdeas((current) => current.filter((item) => item.id !== idea.id));
      setError(null);
      return idea.prompt || idea.title;
    } catch (caught) {
      if (!mountedRef.current) return null;
      setError(errorMessage(caught));
      return null;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  }, []);

  const dismissIdea = useCallback(async (idea: IdeaDto) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(idea.id);
    try {
      await api.updateIdea(idea.id, { status: "dismissed" });
      if (!mountedRef.current) return;
      removedIdsRef.current.add(idea.id);
      setLoading(false);
      setIdeas((current) => current.filter((item) => item.id !== idea.id));
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyId(null);
    }
  }, []);

  const generate = useCallback(
    async (options: { focus?: string; category?: string } = {}) => {
      if (generatingRef.current) return;
      generatingRef.current = true;
      setGenerating(true);
      try {
        await api.generateIdeas({
          count: 2,
          ...(options.focus ? { focus: options.focus } : {}),
          ...(options.category ? { category: options.category } : {}),
        });
        if (!mountedRef.current) return;
        await load();
      } catch (caught) {
        if (!mountedRef.current) return;
        setError(errorMessage(caught));
      } finally {
        generatingRef.current = false;
        if (mountedRef.current) setGenerating(false);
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
