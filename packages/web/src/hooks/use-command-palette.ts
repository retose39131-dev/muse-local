import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { ArtifactDto, ThreadDto } from "@muse/shared";
import {
  buildCommandPaletteResults,
  type PaletteResult,
} from "../lib/command-palette-results";
import { useI18n } from "../lib/i18n";
import { useCommandPaletteSources } from "./use-command-palette-sources";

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
  onOpenFeed?: () => void;
  onOpenIdeas?: () => void;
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
  onOpenFeed,
  onOpenIdeas,
}: CommandPaletteOptions) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef: RefObject<HTMLInputElement | null> =
    useRef<HTMLInputElement>(null);

  const {
    artifacts,
    goals,
    systemFiles,
    memories,
    routines,
    feedPosts,
    ideas,
    searchedThreads,
    searchingThreads,
    error,
  } = useCommandPaletteSources(open, query);

  useEffect(() => {
    setQuery("");
    setActiveIndex(0);
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    if (!open) return [];
    return buildCommandPaletteResults({
      query,
      threads,
      searchedThreads,
      artifacts,
      goals,
      feedPosts,
      ideas,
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
        onOpenFeed,
        onOpenIdeas,
      },
    });
  }, [
    artifacts,
    feedPosts,
    goals,
    ideas,
    locale,
    memories,
    onClose,
    onOpenArtifact,
    onOpenFeed,
    onOpenGoal,
    onOpenIdeas,
    onOpenMemory,
    onOpenRoutine,
    onOpenSystemFile,
    onSelectThread,
    open,
    query,
    routines,
    searchedThreads,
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
    searchingThreads,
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
