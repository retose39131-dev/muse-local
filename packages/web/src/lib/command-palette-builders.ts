import {
  Brain,
  CheckSquare,
  Clock,
  FileText,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";
import {
  MEMORY_CATEGORY_LABELS,
  type ArtifactDto,
  type GoalDto,
  type MemoryDto,
  type RoutineDto,
  type SystemFileEntryDto,
  type ThreadDto,
} from "@muse/shared";
import type { Locale, Translate } from "./i18n";
import { formatRelativeTime } from "./time";

export type PaletteResultKind =
  | "thread"
  | "artifact"
  | "goal"
  | "system_file"
  | "memory"
  | "routine";

export interface PaletteResult {
  id: string;
  kind: PaletteResultKind;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  action: () => void;
  timeLabel?: string;
}

export interface PaletteResultGroup {
  id: string;
  label: string;
  items: PaletteResult[];
}

export interface CommandPaletteActions {
  onClose: () => void;
  onSelectThread: (threadId: string) => void;
  onOpenSystemFile: (path: string) => void;
  onOpenArtifact: (artifact: ArtifactDto) => void;
  onOpenGoal: (goalId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  onOpenMemory: () => void;
}

export interface BuildCommandPaletteResultsInput {
  query: string;
  threads: readonly ThreadDto[];
  artifacts: readonly ArtifactDto[];
  goals: readonly GoalDto[];
  systemFiles: readonly SystemFileEntryDto[];
  memories: readonly MemoryDto[];
  routines: readonly RoutineDto[];
  locale: Locale;
  t: Translate;
  actions: CommandPaletteActions;
  now?: Date;
}

const LEGACY_MAIN_CHAT_TITLE = "Main Chat";
const MAX_PALETTE_RESULTS = 30;

interface RankedPaletteResult {
  score: number;
  result: PaletteResult;
}

function titleScore(title: string, needle: string): number {
  const lower = title.trim().toLowerCase();
  if (lower === needle) return 3;
  if (lower.startsWith(needle)) return 2;
  if (lower.includes(needle)) return 1;
  return 0;
}

function rankMatches<T>(
  items: readonly T[],
  needle: string,
  build: (item: T) => {
    searchText: string;
    scoreText: string;
    result: PaletteResult;
  } | null,
): PaletteResult[] {
  const ranked: RankedPaletteResult[] = [];
  for (const item of items) {
    const candidate = build(item);
    if (!candidate) continue;
    if (needle && !candidate.searchText.toLowerCase().includes(needle)) continue;
    ranked.push({
      score: titleScore(candidate.scoreText, needle),
      result: candidate.result,
    });
  }
  return ranked.sort((a, b) => b.score - a.score).map((entry) => entry.result);
}

export function resolveCommandPaletteThreadTitle(
  thread: ThreadDto,
  t: Translate,
): string {
  const title = thread.title?.trim();
  if (thread.kind === "main" || title === LEGACY_MAIN_CHAT_TITLE) {
    return t("Main Chat");
  }
  return title || t("New side chat");
}

export function sortVisibleThreads(threads: readonly ThreadDto[]): ThreadDto[] {
  return [...threads]
    .filter((thread) => !thread.archived)
    .sort((a, b) => {
      if (a.updatedAt !== b.updatedAt) {
        return a.updatedAt < b.updatedAt ? 1 : -1;
      }
      return a.id.localeCompare(b.id);
    });
}

export function buildThreadPaletteResult(
  thread: ThreadDto,
  t: Translate,
  actions: CommandPaletteActions,
  timeLabel: string,
  resolvedTitle = resolveCommandPaletteThreadTitle(thread, t),
): PaletteResult {
  return {
    id: `thread-${thread.id}`,
    kind: "thread",
    title: resolvedTitle,
    subtitle:
      thread.preview?.trim() ||
      (thread.kind === "main" ? t("Main Chat") : t("Side Chat")),
    icon: MessageSquare,
    timeLabel,
    action: () => {
      actions.onSelectThread(thread.id);
      actions.onClose();
    },
  };
}

export function matchCommandPaletteDomains(
  input: BuildCommandPaletteResultsInput,
  needle: string,
  sortedThreads: readonly ThreadDto[],
): PaletteResult[] {
  const {
    artifacts,
    goals,
    systemFiles,
    memories,
    routines,
    locale,
    t,
    actions,
    now = new Date(),
  } = input;

  const threadResults = rankMatches(sortedThreads, needle, (thread) => {
    const title = resolveCommandPaletteThreadTitle(thread, t);
    return {
      searchText: `${title} ${thread.preview ?? ""}`,
      scoreText: title,
      result: buildThreadPaletteResult(
        thread,
        t,
        actions,
        formatRelativeTime(thread.updatedAt, now, locale),
        title,
      ),
    };
  });

  const artifactResults = rankMatches(artifacts, needle, (artifact) => ({
    searchText: `${artifact.title} ${artifact.fileName}`,
    scoreText: artifact.title,
    result: {
      id: `artifact-${artifact.id}`,
      kind: "artifact",
      title: artifact.title,
      subtitle: t("Artifact · {file}", { file: artifact.fileName }),
      icon: FileText,
      action: () => {
        actions.onOpenArtifact(artifact);
        actions.onClose();
      },
    },
  }));

  const goalResults = rankMatches(goals, needle, (goal) => ({
    searchText: `${goal.title} ${goal.description ?? ""}`,
    scoreText: goal.title,
    result: {
      id: `goal-${goal.id}`,
      kind: "goal",
      title: goal.title,
      subtitle:
        goal.description ||
        t(goal.kind === "tracking" ? "Tracking" : "Long-term goal"),
      icon: CheckSquare,
      action: () => {
        actions.onOpenGoal(goal.id);
        actions.onClose();
      },
    },
  }));

  const systemFileResults = rankMatches(systemFiles, needle, (file) => {
    if (file.kind === "directory") return null;
    return {
      searchText: `${file.name} ${file.path} ${file.description ?? ""}`,
      scoreText: file.name,
      result: {
        id: `system-file-${file.path}`,
        kind: "system_file",
        title: file.name,
        subtitle: t("System File · {path}", { path: file.path }),
        icon: FileText,
        action: () => {
          actions.onOpenSystemFile(file.path);
          actions.onClose();
        },
      },
    };
  });

  const memoryResults = rankMatches(memories, needle, (memory) => ({
    searchText: memory.content,
    scoreText: memory.content,
    result: {
      id: `memory-${memory.id}`,
      kind: "memory",
      title: memory.content,
      subtitle: t("Memory · {category}", {
        category: t(MEMORY_CATEGORY_LABELS[memory.category]),
      }),
      icon: Brain,
      action: () => {
        actions.onOpenMemory();
        actions.onClose();
      },
    },
  }));

  const routineResults = rankMatches(routines, needle, (routine) => ({
    searchText: `${routine.name} ${routine.instruction}`,
    scoreText: routine.name,
    result: {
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
        actions.onOpenRoutine(routine.id);
        actions.onClose();
      },
    },
  }));

  return [
    ...threadResults,
    ...artifactResults,
    ...goalResults,
    ...systemFileResults,
    ...memoryResults,
    ...routineResults,
  ].slice(0, MAX_PALETTE_RESULTS);
}
