import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type {
  ArtifactDto,
  GoalDto,
  MemoryDto,
  RoutineDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import { api } from "../lib/api";
import {
  buildCommandPaletteResults,
  type PaletteResult,
} from "../lib/command-palette-results";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export type { PaletteResult };

export interface CommandPaletteOptions {
  open: boolean;
  threads: ThreadDto[];
  onClose: () => void;
  onSelectThread: (threadId: string) => void;
  onOpenSystemFile: (path: string) => void;
  onOpenArtifact: (artifact: ArtifactDto) => void;
  onOpenGoal: (goalId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  onOpenMemory: () => void;
}

export function useCommandPalette({
  open,
  threads,
  onClose,
  onSelectThread,
  onOpenSystemFile,
  onOpenArtifact,
  onOpenGoal,
  onOpenRoutine,
  onOpenMemory,
}: CommandPaletteOptions) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [systemFiles, setSystemFiles] = useState<SystemFileEntryDto[]>([]);
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef: RefObject<HTMLInputElement | null> =
    useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      loadSeqRef.current += 1;
      return;
    }
    const requestId = ++loadSeqRef.current;
    setQuery("");
    setError(null);
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    Promise.allSettled([
      api.artifacts(),
      api.goals(),
      api.systemFiles(),
      api.memories(),
      api.routines(),
    ]).then((outcomes) => {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      const [
        artifactOutcome,
        goalOutcome,
        filesOutcome,
        memoryOutcome,
        routineOutcome,
      ] = outcomes;
      if (artifactOutcome?.status === "fulfilled") {
        setArtifacts(artifactOutcome.value.artifacts);
      } else if (artifactOutcome?.status === "rejected") {
        setError(errorMessage(artifactOutcome.reason));
      }
      if (goalOutcome?.status === "fulfilled") {
        setGoals(goalOutcome.value.goals);
      }
      if (filesOutcome?.status === "fulfilled") {
        setSystemFiles(filesOutcome.value.files);
      }
      if (memoryOutcome?.status === "fulfilled") {
        setMemories(memoryOutcome.value.memories);
      }
      if (routineOutcome?.status === "fulfilled") {
        setRoutines(routineOutcome.value.routines);
      }
    });
    return () => {
      loadSeqRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    if (!open) return [];
    return buildCommandPaletteResults({
      query,
      threads,
      artifacts,
      goals,
      systemFiles,
      memories,
      routines,
      locale,
      t,
      actions: {
        onClose,
        onSelectThread,
        onOpenSystemFile,
        onOpenArtifact,
        onOpenGoal,
        onOpenRoutine,
        onOpenMemory,
      },
    });
  }, [
    artifacts,
    goals,
    locale,
    memories,
    onClose,
    onOpenArtifact,
    onOpenGoal,
    onOpenMemory,
    onOpenRoutine,
    onOpenSystemFile,
    onSelectThread,
    open,
    query,
    routines,
    systemFiles,
    t,
    threads,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    setActiveIndex((current) => {
      if (results.length === 0) return 0;
      return Math.max(0, Math.min(results.length - 1, current));
    });
  }, [results.length]);

  const moveSelection = useCallback(
    (delta: number) => {
      setActiveIndex((current) => {
        if (results.length === 0) return 0;
        return Math.max(0, Math.min(results.length - 1, current + delta));
      });
    },
    [results.length],
  );

  const moveToStart = useCallback(() => setActiveIndex(0), []);

  const moveToEnd = useCallback(() => {
    setActiveIndex(Math.max(0, results.length - 1));
  }, [results.length]);

  const runIndex = useCallback(
    (index: number) => {
      const item = results[index];
      if (item) item.action();
    },
    [results],
  );

  const runActive = useCallback(() => {
    runIndex(activeIndex);
  }, [activeIndex, runIndex]);

  return {
    query,
    setQuery,
    error,
    inputRef,
    results,
    activeIndex,
    setActiveIndex,
    moveSelection,
    moveToStart,
    moveToEnd,
    runActive,
  };
}
