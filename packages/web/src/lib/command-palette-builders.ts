import {
  Brain, CheckSquare, Clock, FileText, Lightbulb, Newspaper,
} from "lucide-react";
import { MEMORY_CATEGORY_LABELS, type ThreadDto } from "@muse/shared";
import { formatRelativeTime } from "./time";
import {
  buildThreadPaletteResult, mergeSearchThreads, rankMatches,
  resolveCommandPaletteThreadTitle,
  type BuildCommandPaletteResultsInput, type PaletteResult,
} from "./command-palette-ranking";

export {
  buildThreadPaletteResult, resolveCommandPaletteThreadTitle, sortVisibleThreads,
  type BuildCommandPaletteResultsInput, type CommandPaletteActions,
  type PaletteResult, type PaletteResultGroup, type PaletteResultKind,
} from "./command-palette-ranking";

const MAX_PALETTE_RESULTS = 30;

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
