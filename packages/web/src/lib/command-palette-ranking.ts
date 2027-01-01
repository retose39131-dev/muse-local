import { MessageSquare, type LucideIcon } from "lucide-react";
import type {
  ArtifactDto,
  FeedPostDto,
  GoalDto,
  IdeaDto,
  MemoryDto,
  RoutineDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import type { Locale, Translate } from "./i18n";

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

export function rankMatches<T>(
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

export function mergeSearchThreads(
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
