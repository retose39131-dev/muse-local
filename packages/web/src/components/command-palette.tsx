import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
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
  X,
} from "lucide-react";
import type { ArtifactDto, GoalDto, ThreadDto } from "@muse/shared";
import { api } from "../lib/api";
import { translateError, useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";

interface PaletteResult {
  id: string;
  kind: "send" | "thread" | "artifact" | "goal" | "view" | "action";
  title: string;
  subtitle: string;
  icon: typeof Search;
  action: () => void;
}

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
  const [query, setQuery] = useState("");
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
        setError(
          caught instanceof Error ? translateError(caught.message) : t("Something went wrong"),
        );
      });
    return () => window.clearTimeout(timer);
  }, [open, t]);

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
      const title = thread.title?.trim() || (thread.kind === "main" ? t("Main Chat") : t("New side chat"));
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
        subtitle: goal.description || t(goal.kind === "tracking" ? "Tracking" : "Long-term goal"),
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

  if (!open) return null;

  const runFirst = () => {
    const first = results[0];
    if (first) first.action();
    else if (query.trim()) {
      onSendPrompt(query.trim(), activeThreadId);
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Global search")}
      data-testid="command-palette"
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/25 px-4 pt-[12vh] backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="muse-modal-card w-full max-w-[620px] overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_30px_90px_-30px_rgba(17,24,39,0.45)] dark:border-white/10 dark:bg-[#18181B]">
        <div className="flex items-center gap-2.5 border-b border-[#E5E7EB] px-4 py-3 dark:border-white/10">
          <Search className="h-4 w-4 text-[#9CA3AF]" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                runFirst();
              }
              if (event.key === "Escape") onClose();
            }}
            placeholder={t("Search chats, artifacts, goals or type a message…")}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-[#111827] outline-none placeholder:text-[#9CA3AF] dark:text-zinc-100"
          />
          <button
            type="button"
            aria-label={t("Close")}
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="muse-scrollbar max-h-[56vh] overflow-y-auto p-2">
          {error ? (
            <p className="px-3 py-2 text-[12px] text-red-600">{error}</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-6 text-center text-[12.5px] text-[#9CA3AF]">
              {t("No results. Press Enter to send this as a message.")}
            </p>
          ) : (
            results.map((result) => {
              const Icon = result.icon;
              return (
                <button
                  key={result.id}
                  type="button"
                  data-testid="command-palette-result"
                  data-kind={result.kind}
                  onClick={result.action}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#F3F4F6] dark:hover:bg-white/[0.06]"
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F9FAFB] text-[#4B5563] ring-1 ring-black/[0.04] dark:bg-white/[0.05] dark:text-zinc-300 dark:ring-white/10">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-[#111827] dark:text-zinc-100">
                      {result.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-[#6B7280] dark:text-zinc-400">
                      {result.subtitle}
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#D1D5DB]" />
                </button>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-3 border-t border-[#E5E7EB] px-4 py-2 text-[10.5px] text-[#9CA3AF] dark:border-white/10">
          <span>Enter ↵ {t("open")}</span>
          <span>Esc {t("close")}</span>
          <span className="ml-auto">⌘K</span>
        </div>
      </section>
    </div>
  );
}
