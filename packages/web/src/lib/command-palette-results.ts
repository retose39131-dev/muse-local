import {
  Brain,
  CheckSquare,
  Clock,
  FileText,
  MessageSquare,
  Search,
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
  icon: typeof Search;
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

function sortByScore(entries: RankedPaletteResult[]): PaletteResult[] {
  return entries.sort((a, b) => b.score - a.score).map((entry) => entry.result);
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

export function buildCommandPaletteResults(
  input: BuildCommandPaletteResultsInput,
): PaletteResult[] {
  const {
    query,
    threads,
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
  const relativeTime = (iso: string) => formatRelativeTime(iso, now, locale);
  const needle = query.trim().toLowerCase();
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
    return sortedThreads.slice(0, 10).map((thread) => ({
      id: `thread-${thread.id}`,
      kind: "thread",
      title: resolveCommandPaletteThreadTitle(thread, t),
      subtitle:
        thread.preview?.trim() ||
        (thread.kind === "main" ? t("Main Chat") : t("Side Chat")),
      icon: MessageSquare,
      timeLabel: relativeTime(thread.updatedAt),
      action: () => {
        actions.onSelectThread(thread.id);
        actions.onClose();
      },
    }));
  }

  const threadMatches: RankedPaletteResult[] = [];
  for (const thread of sortedThreads) {
    const title = resolveCommandPaletteThreadTitle(thread, t);
    if (!matches(`${title} ${thread.preview ?? ""}`)) continue;
    threadMatches.push({
      score: titleScore(title, needle),
      result: {
        id: `thread-${thread.id}`,
        kind: "thread",
        title,
        subtitle:
          thread.preview?.trim() ||
          (thread.kind === "main" ? t("Main Chat") : t("Side Chat")),
        icon: MessageSquare,
        timeLabel: relativeTime(thread.updatedAt),
        action: () => {
          actions.onSelectThread(thread.id);
          actions.onClose();
        },
      },
    });
  }

  const artifactMatches: RankedPaletteResult[] = [];
  for (const artifact of artifacts) {
    if (!matches(`${artifact.title} ${artifact.fileName}`)) continue;
    artifactMatches.push({
      score: titleScore(artifact.title, needle),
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
    });
  }

  const goalMatches: RankedPaletteResult[] = [];
  for (const goal of goals) {
    if (!matches(`${goal.title} ${goal.description ?? ""}`)) continue;
    goalMatches.push({
      score: titleScore(goal.title, needle),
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
    });
  }

  const systemFileMatches: RankedPaletteResult[] = [];
  for (const file of systemFiles) {
    if (
      file.kind === "directory" ||
      !matches(`${file.name} ${file.path} ${file.description ?? ""}`)
    ) {
      continue;
    }
    systemFileMatches.push({
      score: titleScore(file.name, needle),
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
    });
  }

  const memoryMatches: RankedPaletteResult[] = [];
  for (const memory of memories) {
    if (!matches(memory.content)) continue;
    memoryMatches.push({
      score: titleScore(memory.content, needle),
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
    });
  }

  const routineMatches: RankedPaletteResult[] = [];
  for (const routine of routines) {
    if (!matches(`${routine.name} ${routine.instruction}`)) continue;
    routineMatches.push({
      score: titleScore(routine.name, needle),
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
    });
  }

  return [
    ...sortByScore(threadMatches),
    ...sortByScore(artifactMatches),
    ...sortByScore(goalMatches),
    ...sortByScore(systemFileMatches),
    ...sortByScore(memoryMatches),
    ...sortByScore(routineMatches),
  ].slice(0, 30);
}

export function groupCommandPaletteResults(
  results: readonly PaletteResult[],
  query: string,
  t: Translate,
): PaletteResultGroup[] {
  const trimmed = query.trim();
  const groupLabel: Record<PaletteResultKind, string> = {
    thread: trimmed ? t("Threads") : t("Recent Chats"),
    artifact: t("Artifacts"),
    goal: t("Goals"),
    system_file: t("System Files"),
    memory: t("Memory"),
    routine: t("Routines"),
  };
  const groups: PaletteResultGroup[] = [];
  for (const result of results) {
    const id = trimmed ? result.kind : "recent";
    let group = groups.find((item) => item.id === id);
    if (!group) {
      group = {
        id,
        label: trimmed ? groupLabel[result.kind] : t("Recent Chats"),
        items: [],
      };
      groups.push(group);
    }
    group.items.push(result);
  }
  return groups;
}
