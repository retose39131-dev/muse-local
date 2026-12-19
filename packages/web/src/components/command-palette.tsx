import type { KeyboardEvent } from "react";
import type { ArtifactDto, ThreadDto } from "@muse/shared";
import { useCommandPalette } from "../hooks/use-command-palette";
import { useI18n } from "../lib/i18n";
import { CommandPaletteDialog, type CommandPaletteGroup } from "./common/command-palette-dialog";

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
}) {
  const { t } = useI18n();
  const {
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
  });

  if (!open) return null;

  const groups: CommandPaletteGroup[] = [];
  const trimmed = query.trim();
  const groupLabel: Record<string, string> = {
    thread: trimmed ? t("Threads") : t("Recent Chats"),
    artifact: t("Artifacts"),
    goal: t("Goals"),
    system_file: t("System Files"),
    memory: t("Memory"),
    routine: t("Routines"),
  };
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
    group.items.push({
      id: result.id,
      kind: result.kind,
      title: result.title,
      subtitle: result.subtitle,
      icon: result.icon,
      action: result.action,
      timeLabel: result.timeLabel,
    });
  }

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
      emptyText={trimmed ? t("No results found.") : t("No recent chats yet.")}
      error={error}
    />
  );
}
