import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  CheckSquare,
  FileText,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Newspaper,
  Search,
  Send,
  Settings,
} from "lucide-react";
import type { ArtifactDto, GoalDto, ThreadDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";

export interface PaletteResult {
  id: string;
  kind: "send" | "thread" | "artifact" | "goal" | "view" | "action";
  title: string;
  subtitle: string;
  icon: typeof Search;
  action: () => void;
}

export interface CommandPaletteOptions {
  open: boolean;
  threads: ThreadDto[];
  activeThreadId: string;
  onClose: () => void;
  onNavigate: (view: ViewId) => void;
  onSelectThread: (threadId: string) => void;
  onSendPrompt: (prompt: string, threadId?: string) => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
}

export function useCommandPalette({
  open,
  threads,
  activeThreadId,
  onClose,
  onNavigate,
  onSelectThread,
  onSendPrompt,
  onOpenSettings,
  onOpenShortcuts,
}: CommandPaletteOptions) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef: RefObject<HTMLInputElement | null> =
    useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setError(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    Promise.all([api.artifacts(), api.goals()])
      .then(([artifactResult, goalResult]) => {
        setArtifacts(artifactResult.artifacts);
        setGoals(goalResult.goals);
      })
      .catch((caught) => {
        setError(errorMessage(caught));
      });
    return () => window.clearTimeout(timer);
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    if (!open) return [];
    const needle = query.trim().toLowerCase();
    const items: PaletteResult[] = [];
    if (needle) {
      items.push({
        id: "send-current",
        kind: "send",
        title: t('Send to Muse: "{query}"', { query: query.trim() }),
        subtitle: activeThreadId === "main" ? t("Main Chat") : t("Side Chat"),
        icon: Send,
        action: () => {
          onSendPrompt(query.trim(), activeThreadId);
          onClose();
        },
      });
    } else {
      const quick: Array<[ViewId, string, typeof Search]> = [
        ["main", t("Chat"), MessageSquare],
        ["feed", t("Feed"), Newspaper],
        ["ideas", t("Ideas"), Lightbulb],
        ["goals", t("Goals"), CheckSquare],
        ["library", t("Library"), LayoutGrid],
      ];
      for (const [view, title, icon] of quick) {
        items.push({
          id: `view-${view}`,
          kind: "view",
          title,
          subtitle: t("Jump to view"),
          icon,
          action: () => {
            onNavigate(view);
            onClose();
          },
        });
      }
      items.push(
        {
          id: "action-settings",
          kind: "action",
          title: t("Settings"),
          subtitle: "⌘,",
          icon: Settings,
          action: () => {
            onOpenSettings();
            onClose();
          },
        },
        {
          id: "action-shortcuts",
          kind: "action",
          title: t("Keyboard shortcuts"),
          subtitle: "⌘/",
          icon: Keyboard,
          action: () => {
            onOpenShortcuts();
            onClose();
          },
        },
      );
    }

    const matches = (text: string) => !needle || text.toLowerCase().includes(needle);
    for (const thread of threads) {
      const title =
        thread.title?.trim() ||
        (thread.kind === "main" ? t("Main Chat") : t("New side chat"));
      if (!matches(title)) continue;
      items.push({
        id: `thread-${thread.id}`,
        kind: "thread",
        title,
        subtitle: thread.kind === "main" ? t("Main Chat") : t("Side Chat"),
        icon: MessageSquare,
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
          onNavigate("library");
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
        subtitle:
          goal.description ||
          t(goal.kind === "tracking" ? "Tracking" : "Long-term goal"),
        icon: CheckSquare,
        action: () => {
          onNavigate("goals");
          onClose();
        },
      });
    }
    return items.slice(0, 20);
  }, [
    activeThreadId,
    artifacts,
    goals,
    onClose,
    onNavigate,
    onOpenSettings,
    onOpenShortcuts,
    onSelectThread,
    onSendPrompt,
    open,
    query,
    t,
    threads,
  ]);

  const runFirst = () => {
    const first = results[0];
    if (first) first.action();
    else if (query.trim()) {
      onSendPrompt(query.trim(), activeThreadId);
      onClose();
    }
  };

  return { query, setQuery, error, inputRef, results, runFirst };
}
