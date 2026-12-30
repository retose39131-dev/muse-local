import type { Translate } from "./i18n";
import { formatRelativeTime } from "./time";
import {
  buildThreadPaletteResult,
  matchCommandPaletteDomains,
  resolveCommandPaletteThreadTitle,
  sortVisibleThreads,
  type BuildCommandPaletteResultsInput,
  type CommandPaletteActions,
  type PaletteResult,
  type PaletteResultGroup,
  type PaletteResultKind,
} from "./command-palette-builders";

export {
  resolveCommandPaletteThreadTitle,
  type BuildCommandPaletteResultsInput,
  type CommandPaletteActions,
  type PaletteResult,
  type PaletteResultGroup,
  type PaletteResultKind,
};

const MAX_RECENT_THREADS = 10;

export function buildCommandPaletteResults(
  input: BuildCommandPaletteResultsInput,
): PaletteResult[] {
  const { query, threads, locale, t, actions, now = new Date() } = input;
  const needle = query.trim().toLowerCase();
  const sortedThreads = sortVisibleThreads(threads);

  if (!needle) {
    return sortedThreads
      .slice(0, MAX_RECENT_THREADS)
      .map((thread) =>
        buildThreadPaletteResult(
          thread,
          t,
          actions,
          formatRelativeTime(thread.updatedAt, now, locale),
        ),
      );
  }

  return matchCommandPaletteDomains(input, needle, sortedThreads);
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
    feed: t("Feed"),
    idea: t("Ideas"),
    system_file: t("System Files"),
    memory: t("Memory"),
    routine: t("Routines"),
  };
  const groups: PaletteResultGroup[] = [];
  for (const result of results) {
    const id = trimmed ? result.kind : "recent";
    let group = groups.find((item) => item.id === id);
    if (!group) {
      group = { id, label: trimmed ? groupLabel[result.kind] : t("Recent Chats"), items: [] };
      groups.push(group);
    }
    group.items.push(result);
  }
  return groups;
}
