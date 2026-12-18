import type { ThreadDto } from "@muse/shared";
import { useCommandPalette } from "../hooks/use-command-palette";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import {
  CommandPaletteDialog,
  type CommandPaletteGroup,
} from "./common/command-palette-dialog";

export function CommandPalette({
  open,
  onClose,
  threads,
  activeThreadId,
  onNavigate,
  onSelectThread,
  onSendPrompt,
  onOpenSettings,
  onOpenShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  threads: ThreadDto[];
  activeThreadId: string;
  onNavigate: (view: ViewId) => void;
  onSelectThread: (threadId: string) => void;
  onSendPrompt: (prompt: string, threadId?: string) => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
}) {
  const { t } = useI18n();
  const { query, setQuery, error, inputRef, results, runFirst } =
    useCommandPalette({
      open,
      threads,
      activeThreadId,
      onClose,
      onNavigate,
      onSelectThread,
      onSendPrompt,
      onOpenSettings,
      onOpenShortcuts,
    });

  if (!open) return null;

  const groups: CommandPaletteGroup[] = [
    {
      id: query.trim() ? "results" : "recent",
      label: query.trim() ? undefined : t("Recent"),
      items: results.map((result) => ({
        id: result.id,
        kind: result.kind,
        title: result.title,
        subtitle: result.subtitle,
        icon: result.icon,
        action: result.action,
      })),
    },
  ];

  return (
    <CommandPaletteDialog
      open={open}
      title={t("Global search")}
      placeholder={t("Search")}
      closeLabel={t("Close")}
      query={query}
      onQueryChange={setQuery}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          runFirst();
        }
      }}
      inputRef={inputRef}
      groups={groups}
      emptyText={t("No results. Press Enter to send this as a message.")}
      error={error}
    />
  );
}
