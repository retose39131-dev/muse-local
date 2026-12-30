import {
  Brain,
  CheckSquare,
  Clock,
  FileText,
  Lightbulb,
  MessageSquare,
  Newspaper,
  type LucideIcon,
} from "lucide-react";
import {
  MEMORY_CATEGORY_LABELS,
  type ArtifactDto,
  type FeedPostDto,
  type GoalDto,
  type IdeaDto,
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
  | "feed"
  | "idea"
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
  onOpenFeed?: () => void;
  onOpenIdeas?: () => void;
}

export interface BuildCommandPaletteResultsInput {
  query: string;
  threads: readonly ThreadDto[];
  searchedThreads?: readonly ThreadDto[];
  artifacts: readonly ArtifactDto[];
  goals: readonly GoalDto[];
  feedPosts?: readonly FeedPostDto[];
  ideas?: readonly IdeaDto[];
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

function bestTitleScore(
  candidates: string | readonly string[],
  needle: string,
): number {
  if (typeof candidates === "string") return titleScore(candidates, needle);
  let best = 0;
  for (const text of candidates) {
    best = Math.max(best, titleScore(text, needle));
  }
  return best;
}

function rankMatches<T>(
  items: readonly T[],
  needle: string,
  build: (item: T) => {
    searchText: string;
    scoreText: string | readonly string[];
    result: PaletteResult;
    forceInclude?: boolean;
  } | null,
): PaletteResult[] {
  const ranked: RankedPaletteResult[] = [];
  for (const item of items) {
    const candidate = build(item);
    if (!candidate) continue;
    if (
      needle &&
      !candidate.forceInclude &&
      !candidate.searchText.toLowerCase().includes(needle)
    ) {
      continue;
    }
    ranked.push({
      score: bestTitleScore(candidate.scoreText, needle),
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

function compareThreadsByRecency(a: ThreadDto, b: ThreadDto): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt < b.updatedAt ? 1 : -1;
  }
  return a.id.localeCompare(b.id);
}

export function sortVisibleThreads(threads: readonly ThreadDto[]): ThreadDto[] {
  return [...threads]
    .filter((thread) => !thread.archived)
    .sort(compareThreadsByRecency);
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

function mergeSearchThreads(
  sortedThreads: readonly ThreadDto[],
  searchedThreads: readonly ThreadDto[],
): { merged: ThreadDto[]; serverMatchedIds: Set<string> } {
  if (searchedThreads.length === 0) {
    return { merged: [...sortedThreads], serverMatchedIds: new Set() };
  }
  const serverById = new Map<string, ThreadDto>();
  for (const thread of searchedThreads) {
    serverById.set(thread.id, thread);
  }
  const seen = new Set<string>();
  const merged: ThreadDto[] = [];
  for (const thread of sortedThreads) {
    seen.add(thread.id);
    const server = serverById.get(thread.id);
    merged.push(
      server
        ? { ...thread, preview: server.preview ?? thread.preview }
        : thread,
    );
  }
  const extraServerThreads = [...searchedThreads].sort(compareThreadsByRecency);
  for (const thread of extraServerThreads) {
    if (seen.has(thread.id)) continue;
    seen.add(thread.id);
    merged.push(thread);
  }
  return { merged, serverMatchedIds: new Set(serverById.keys()) };
}

export function matchCommandPaletteDomains(
  input: BuildCommandPaletteResultsInput,
  needle: string,
  sortedThreads: readonly ThreadDto[],
): PaletteResult[] {
  const {
    searchedThreads = [],
    artifacts,
    goals,
    feedPosts = [],
    ideas = [],
    systemFiles,
    memories,
    routines,
    locale,
    t,
    actions,
    now = new Date(),
  } = input;

  const { merged: combinedThreads, serverMatchedIds } = mergeSearchThreads(
    sortedThreads,
    searchedThreads,
  );

  const threadResults = rankMatches(combinedThreads, needle, (thread) => {
    const title = resolveCommandPaletteThreadTitle(thread, t);
    return {
      searchText: `${title} ${thread.preview ?? ""}`,
      scoreText: title,
      forceInclude: serverMatchedIds.has(thread.id),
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

  const feedResults = rankMatches(feedPosts, needle, (post) => {
    const summary = post.summary?.trim();
    const source = post.source?.trim();
    const snippet = post.content.replace(/\s+/g, " ").trim();
    return {
      searchText: `${post.title} ${post.content} ${summary ?? ""} ${source ?? ""} ${post.category ?? ""} ${(post.tags ?? []).join(" ")}`,
      scoreText: post.title,
      result: {
        id: `feed-${post.id}`,
        kind: "feed",
        title: post.title,
        subtitle:
          summary ||
          (source ? `${t("Feed")} · ${source}` : snippet || t("Feed")),
        icon: Newspaper,
        timeLabel: formatRelativeTime(post.createdAt, now, locale),
        action: () => {
          actions.onOpenFeed?.();
          actions.onClose();
        },
      },
    };
  });

  const ideaResults = rankMatches(ideas, needle, (idea) => {
    if (idea.status === "dismissed") return null;
    return {
      searchText: `${idea.title} ${idea.description} ${idea.category} ${idea.prompt}`,
      scoreText: idea.title,
      result: {
        id: `idea-${idea.id}`,
        kind: "idea",
        title: idea.title,
        subtitle:
          idea.description?.trim() ||
          (idea.category ? `${t("Ideas")} · ${idea.category}` : t("Ideas")),
        icon: Lightbulb,
        action: () => {
          actions.onOpenIdeas?.();
          actions.onClose();
        },
      },
    };
  });

  const systemFileResults = rankMatches(systemFiles, needle, (file) => {
    if (file.kind === "directory") return null;
    return {
      searchText: `${file.name} ${file.path} ${file.description ?? ""}`,
      scoreText: [file.name, file.path],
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
    ...feedResults,
    ...ideaResults,
    ...systemFileResults,
    ...memoryResults,
    ...routineResults,
  ].slice(0, MAX_PALETTE_RESULTS);
}
