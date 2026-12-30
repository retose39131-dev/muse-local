import type { KeyboardEvent } from "react";
import type { ArtifactDto, ThreadDto } from "@muse/shared";
import { useCommandPalette } from "../hooks/use-command-palette";
import { groupCommandPaletteResults } from "../lib/command-palette-results";
import { useI18n } from "../lib/i18n";
import { CommandPaletteDialog } from "./common/command-palette-dialog";

export function CommandPalette({
  open,
  onClose,
  threads,
  onSelectThread,
  onOpenSystemFile,
  onOpenArtifact,
  onOpenGoal,
  onOpenRoutine,
  onOpenMemory,
  onOpenFeed,
  onOpenIdeas,
}: {
  open: boolean;
  onClose: () => void;
  threads: ThreadDto[];
  onSelectThread: (threadId: string) => void;
  onOpenSystemFile: (path: string) => void;
  onOpenArtifact: (artifact: ArtifactDto) => void;
  onOpenGoal: (goalId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  onOpenMemory: () => void;
  onOpenFeed?: () => void;
  onOpenIdeas?: () => void;
}) {
  const { t } = useI18n();
  const {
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
  } = useCommandPalette({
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
  });

  if (!open) return null;

  const trimmed = query.trim();
  const groups = groupCommandPaletteResults(results, query, t);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveToStart();
    } else if (event.key === "End") {
      event.preventDefault();
      moveToEnd();
    } else if (event.key === "Enter") {
      event.preventDefault();
      runActive();
    }
  };

  return (
    <CommandPaletteDialog
      open={open}
      title={t("Global search")}
      placeholder={
        trimmed
          ? t("Search threads, Artifacts, Goals, System Files, Memory and Routines")
          : t("Search")
      }
      closeLabel={t("Close")}
      query={query}
      onQueryChange={setQuery}
      onClose={onClose}
      onKeyDown={handleKeyDown}
      inputRef={inputRef}
      groups={groups}
      activeIndex={activeIndex}
      onActiveIndexChange={setActiveIndex}
      emptyText={
        trimmed
          ? searchingThreads
            ? t("Searching…")
            : t("No results found.")
          : t("No recent chats yet.")
      }
      error={error}
    />
  );
}
