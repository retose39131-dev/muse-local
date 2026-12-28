import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Brain, CheckSquare, Clock, FileText, MessageSquare, Search } from "lucide-react";
import {
  MEMORY_CATEGORY_LABELS,
  type ArtifactDto,
  type GoalDto,
  type MemoryDto,
  type RoutineDto,
  type SystemFileEntryDto,
  type ThreadDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { formatRelativeTime } from "../lib/time";

export interface PaletteResult {
  id: string;
  kind: "thread" | "artifact" | "goal" | "system_file" | "memory" | "routine";
  title: string;
  subtitle: string;
  icon: typeof Search;
  action: () => void;
  timeLabel?: string;
}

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

const LEGACY_MAIN_CHAT_TITLE = "Main Chat";

function threadTitle(thread: ThreadDto, t: (key: string) => string): string {
  const title = thread.title?.trim();
  if (thread.kind === "main" || title === LEGACY_MAIN_CHAT_TITLE) {
    return t("Main Chat");
  }
  return title || t("New side chat");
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
  const inputRef: RefObject<HTMLInputElement | null> = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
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
      if (cancelled) return;
      const [artifactOutcome, goalOutcome, filesOutcome, memoryOutcome, routineOutcome] = outcomes;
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
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    if (!open) return [];
    const now = new Date();
    const relativeTime = (iso: string) => formatRelativeTime(iso, now, locale);
    const needle = query.trim().toLowerCase();
    const items: PaletteResult[] = [];
    const matches = (text: string | null | undefined) =>
      !needle || (text ?? "").toLowerCase().includes(needle);

    const sortedThreads = [...threads]
      .filter((thread) => !thread.archived)
      .sort((a, b) => {
        if (a.updatedAt !== b.updatedAt) {
          return a.updatedAt < b.updatedAt ? 1 : -1;
        }
        return a.id.localeCompare(b.id);
      });

    if (!needle) {
      for (const thread of sortedThreads.slice(0, 10)) {
        const title = threadTitle(thread, t);
        items.push({
          id: `thread-${thread.id}`,
          kind: "thread",
          title,
          subtitle:
            thread.preview?.trim() || (thread.kind === "main" ? t("Main Chat") : t("Side Chat")),
          icon: MessageSquare,
          timeLabel: relativeTime(thread.updatedAt),
          action: () => {
            onSelectThread(thread.id);
            onClose();
          },
        });
      }
      return items;
    }

    for (const thread of sortedThreads) {
      const title = threadTitle(thread, t);
      if (!matches(`${title} ${thread.preview ?? ""}`)) continue;
      items.push({
        id: `thread-${thread.id}`,
        kind: "thread",
        title,
        subtitle:
          thread.preview?.trim() || (thread.kind === "main" ? t("Main Chat") : t("Side Chat")),
        icon: MessageSquare,
        timeLabel: relativeTime(thread.updatedAt),
        action: () => {
          onSelectThread(thread.id);
          onClose();
        },
      });
    }
    for (const artifact of artifacts) {
      if (!matches(`${artifact.title} ${artifact.fileName}`)) continue;
      items.push({
        id: `artifact-${artifact.id}`,
        kind: "artifact",
        title: artifact.title,
        subtitle: t("Artifact · {file}", { file: artifact.fileName }),
        icon: FileText,
        action: () => {
          onOpenArtifact(artifact);
          onClose();
        },
      });
    }
    for (const goal of goals) {
      if (!matches(`${goal.title} ${goal.description ?? ""}`)) continue;
      items.push({
        id: `goal-${goal.id}`,
        kind: "goal",
        title: goal.title,
        subtitle: goal.description || t(goal.kind === "tracking" ? "Tracking" : "Long-term goal"),
        icon: CheckSquare,
        action: () => {
          onOpenGoal(goal.id);
          onClose();
        },
      });
    }
    for (const file of systemFiles) {
      if (
        file.kind === "directory" ||
        !matches(`${file.name} ${file.path} ${file.description ?? ""}`)
      ) {
        continue;
      }
      items.push({
        id: `system-file-${file.path}`,
        kind: "system_file",
        title: file.name,
        subtitle: t("System File · {path}", { path: file.path }),
        icon: FileText,
        action: () => {
          onOpenSystemFile(file.path);
          onClose();
        },
      });
    }
    for (const memory of memories) {
      if (!matches(memory.content)) continue;
      items.push({
        id: `memory-${memory.id}`,
        kind: "memory",
        title: memory.content,
        subtitle: t("Memory · {category}", {
          category: t(MEMORY_CATEGORY_LABELS[memory.category]),
        }),
        icon: Brain,
        action: () => {
          onOpenMemory();
          onClose();
        },
      });
    }
    for (const routine of routines) {
      if (!matches(`${routine.name} ${routine.instruction}`)) continue;
      items.push({
        id: `routine-${routine.id}`,
        kind: "routine",
        title: routine.name,
        subtitle: t("Routine · {schedule}", {
          schedule:
            routine.scheduleType === "once"
              ? t("One-time")
              : (routine.cronExpression ?? t("Recurring")),
        }),
        icon: Clock,
        action: () => {
          onOpenRoutine(routine.id);
          onClose();
        },
      });
    }
    return items.slice(0, 30);
  }, [
    artifacts,
    goals,
    memories,
    onClose,
    onOpenArtifact,
    onOpenGoal,
    onOpenMemory,
    onOpenRoutine,
    onOpenSystemFile,
    onSelectThread,
    locale,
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
