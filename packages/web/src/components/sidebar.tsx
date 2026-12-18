import { useState, type FormEvent } from "react";
import {
  Activity,
  Archive,
  Check,
  ChevronDown,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  MessageSquare,
  Mic,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  ActiveRunSummary,
  RunStatus,
  ThreadDto,
} from "@muse/shared";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import { cn } from "../lib/utils";
import type { LibraryFilter } from "./views/library-view";

interface SidebarProps {
  collapsed: boolean;
  activeView: ViewId;
  activeThreadId: string;
  threads: ThreadDto[];
  threadsError?: string | null;
  activeRuns: ActiveRunSummary[];
  libraryFilter: LibraryFilter;
  onLibraryFilterChange: (filter: LibraryFilter) => void;
  onClose: () => void;
  onSelect: (view: ViewId) => void;
  onSelectThread: (threadId: string) => void;
  onCreateSideThread: () => void;
  onRenameThread: (threadId: string, title: string) => void;
  onTogglePinThread: (threadId: string, pinned: boolean) => void;
  onArchiveThread: (threadId: string, archived: boolean) => void;
  onDeleteThread: (threadId: string) => void;
}

function displayTitle(thread: ThreadDto, t: (s: string) => string): string {
  const title = thread.title?.trim();
  if (!title || title === "New side chat") return t("New side chat");
  return title;
}

function activeRunLabel(status: RunStatus, t: (s: string) => string): string {
  return t(
    status
      .replaceAll("_", " ")
      .replace(/^./, (char) => char.toUpperCase()),
  );
}

export function Sidebar({
  collapsed,
  activeView,
  activeThreadId,
  threads,
  threadsError,
  activeRuns,
  libraryFilter,
  onLibraryFilterChange,
  onClose,
  onSelect,
  onSelectThread,
  onCreateSideThread,
  onRenameThread,
  onTogglePinThread,
  onArchiveThread,
  onDeleteThread,
}: SidebarProps) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const activeRunByThread = new Map(
    activeRuns.map((run) => [run.threadId, run] as const),
  );
  const mainRun = activeRunByThread.get("main") ?? null;

  const needle = search.trim().toLowerCase();
  const sideThreads = threads.filter((thread) => thread.kind === "side");
  const activeSideThreads = sideThreads.filter(
    (thread) =>
      !thread.archived &&
      (!needle || displayTitle(thread, t).toLowerCase().includes(needle)),
  );
  const archivedSideThreads = sideThreads.filter(
    (thread) =>
      thread.archived &&
      (!needle || displayTitle(thread, t).toLowerCase().includes(needle)),
  );

  const startRename = (thread: ThreadDto) => {
    setRenamingId(thread.id);
    setRenameDraft(displayTitle(thread, t));
  };

  const commitRename = (thread: ThreadDto) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== displayTitle(thread, t)) {
      onRenameThread(thread.id, trimmed);
    }
    setRenamingId(null);
  };

  const actionClass =
    "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] transition hover:bg-white hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-zinc-100";

  const renderItem = (thread: ThreadDto) => {
    const active = activeView === "main" && activeThreadId === thread.id;
    const activeRunStatus = activeRunByThread.get(thread.id)?.status ?? null;
    const renaming = renamingId === thread.id;
    return (
      <div
        key={thread.id}
        data-testid="side-chat-item"
        data-thread-id={thread.id}
        data-pinned={thread.pinned ? "true" : "false"}
        data-archived={thread.archived ? "true" : "false"}
        data-active-run={activeRunStatus ? "true" : "false"}
        className={cn(
          "group flex items-center gap-0.5 rounded-xl px-1 py-0.5 text-sm transition",
          active
            ? "bg-white text-[#111827] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:bg-white/[0.09] dark:text-white"
            : "text-[#4B5563] hover:bg-white/70 hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-white",
        )}
      >
        {renaming ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              commitRename(thread);
            }}
            className="flex min-w-0 flex-1 items-center gap-1"
          >
            <input
              data-testid="side-chat-rename-input"
              autoFocus
              aria-label={t("Side chat title")}
              value={renameDraft}
              maxLength={120}
              onChange={(event) => setRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setRenamingId(null);
              }}
              className="min-w-0 flex-1 rounded-md border border-[#D1D5DB] bg-white px-1.5 py-1 text-[12.5px] text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-900/10"
            />
            <button
              type="submit"
              data-testid="side-chat-rename-save"
              aria-label={t("Save side chat title")}
              className={actionClass}
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="side-chat-rename-cancel"
              aria-label={t("Cancel side chat rename")}
              onClick={() => setRenamingId(null)}
              className={actionClass}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              data-testid="side-chat-select"
              onClick={() => onSelectThread(thread.id)}
              aria-current={active ? "page" : undefined}
              title={displayTitle(thread, t)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium"
            >
              <span className="truncate">{displayTitle(thread, t)}</span>
              {activeRunStatus ? (
                <span
                  data-testid="side-chat-active-run"
                  data-run-status={activeRunStatus}
                  title={`${t("Activity")} · ${activeRunLabel(activeRunStatus, t)}`}
                  className="ml-auto inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-sky-600"
                >
                  <Activity className="h-3.5 w-3.5 animate-pulse-soft" />
                </span>
              ) : null}
            </button>
            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
              <button
                type="button"
                data-testid="side-chat-pin"
                aria-label={thread.pinned ? t("Unpin side chat") : t("Pin side chat")}
                title={thread.pinned ? t("Unpin side chat") : t("Pin side chat")}
                onClick={() => onTogglePinThread(thread.id, !thread.pinned)}
                className={actionClass}
              >
                <Pin className={cn("h-3.5 w-3.5", thread.pinned && "fill-current")} />
              </button>
              <button
                type="button"
                data-testid="side-chat-rename"
                aria-label={t("Rename side chat")}
                title={t("Rename side chat")}
                onClick={() => startRename(thread)}
                className={actionClass}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid={thread.archived ? "side-chat-unarchive" : "side-chat-archive"}
                aria-label={thread.archived ? t("Unarchive side chat") : t("Archive side chat")}
                title={thread.archived ? t("Unarchive side chat") : t("Archive side chat")}
                onClick={() => onArchiveThread(thread.id, !thread.archived)}
                className={actionClass}
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid="side-chat-delete"
                aria-label={t("Delete side chat")}
                title={t("Delete side chat")}
                onClick={() => onDeleteThread(thread.id)}
                className={cn(actionClass, "hover:text-red-600")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const libraryItem = (
    id: LibraryFilter,
    label: string,
    icon: typeof LayoutGrid,
    testId: string,
  ) => {
    const Icon = icon;
    const active = libraryFilter === id;
    return (
      <button
        key={id}
        type="button"
        data-testid={testId}
        onClick={() => onLibraryFilterChange(id)}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] font-medium transition",
          active
            ? "bg-[#EEF0F3] text-[#111827] dark:bg-white/[0.09] dark:text-white"
            : "text-[#4B5563] hover:bg-white/70 hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.04]",
        )}
      >
        <Icon className="h-4 w-4 shrink-0 opacity-75" strokeWidth={1.8} />
        <span className="truncate">{t(label)}</span>
      </button>
    );
  };

  return (
    <>
      <aside
        aria-label={t("Side Chats")}
        data-testid="sidebar"
        data-collapsed={collapsed ? "true" : "false"}
        className={cn(
          "muse-context-sidebar fixed inset-y-0 left-0 z-50 flex w-[264px] max-w-[86vw] flex-col border-r border-[#E5E7EB] bg-[#F9FAFB] text-[#111827] shadow-[18px_0_50px_-30px_rgba(17,24,39,0.25)] transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-white/10 dark:bg-[#161617] dark:text-zinc-50 md:static md:z-auto md:max-w-none md:shadow-none",
          collapsed
            ? "max-md:pointer-events-none max-md:-translate-x-full max-md:opacity-0 md:w-0 md:overflow-hidden md:border-r-0 md:opacity-0 md:pointer-events-none"
            : "max-md:translate-x-0 max-md:opacity-100 md:w-[240px] md:opacity-100",
        )}
      >
        <div className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-3">
          {activeView === "library" ? (
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                data-testid="library-sidebar-search"
                value={librarySearch}
                onChange={(event) => setLibrarySearch(event.target.value)}
                placeholder={t("Search")}
                className="h-8 w-full rounded-full border-transparent bg-[#EEF0F3] pl-8 pr-3 text-[12px] text-[#111827] outline-none placeholder:text-[#9CA3AF] focus:bg-white dark:bg-white/[0.07] dark:text-zinc-100"
              />
            </div>
          ) : (
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                data-testid="side-chat-search"
                aria-label={t("Search side chats")}
                type="search"
                value={search}
                placeholder={t("Search")}
                onChange={(event) => setSearch(event.target.value)}
                className="h-8 w-full rounded-full border-transparent bg-[#EEF0F3] pl-8 pr-3 text-[12px] text-[#111827] outline-none placeholder:text-[#9CA3AF] focus:bg-white dark:bg-white/[0.07] dark:text-zinc-100"
              />
            </div>
          )}
          <button
            type="button"
            data-testid="sidebar-close"
            aria-label={t("Collapse sidebar")}
            title={t("Collapse sidebar")}
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6B7280] transition hover:bg-white hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="muse-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3">
          {activeView === "library" ? (
            <>
              <div className="mt-1 space-y-0.5">
                <p className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#9CA3AF]">
                  {t("Artifacts")}
                </p>
                {libraryItem("all", "All artifacts", LayoutGrid, "library-filter-all")}
                {libraryItem("documents", "Documents", FileText, "library-filter-documents")}
                {libraryItem("web", "Web artifacts", Globe, "library-filter-web")}
              </div>
              <div className="mt-4 space-y-0.5">
                <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#9CA3AF]">
                  {t("Media")}
                </p>
                {libraryItem("images", "Images", ImageIcon, "library-filter-images")}
                {libraryItem("videos", "Videos", Film, "library-filter-videos")}
                {libraryItem("podcasts", "Podcasts", Mic, "library-filter-podcasts")}
              </div>
              <button
                type="button"
                data-testid="library-system-files"
                onClick={() => onLibraryFilterChange("system")}
                className={cn(
                  "mt-auto flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[12.5px] font-medium transition",
                  libraryFilter === "system"
                    ? "bg-[#EEF0F3] text-[#111827] dark:bg-white/[0.09] dark:text-white"
                    : "text-[#4B5563] hover:bg-white/70 hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.04]",
                )}
              >
                <FolderOpen className="h-4 w-4 shrink-0 opacity-75" strokeWidth={1.8} />
                {t("System files")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="nav-main"
                data-active-run={mainRun ? "true" : "false"}
                onClick={() => {
                  onSelect("main");
                  onSelectThread("main");
                }}
                aria-current={activeView === "main" && activeThreadId === "main" ? "page" : undefined}
                className={cn(
                  "mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition",
                  activeView === "main" && activeThreadId === "main"
                    ? "bg-[#EEF0F3] text-[#111827] dark:bg-white/[0.09] dark:text-white"
                    : "text-[#4B5563] hover:bg-white/70 hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.05]",
                )}
              >
                <MessageSquare className="h-[16px] w-[16px] shrink-0" strokeWidth={1.9} />
                <span className="truncate">{t("Main chat")}</span>
                {mainRun ? (
                  <span
                    data-testid="main-active-run"
                    data-run-status={mainRun.status}
                    title={`${t("Activity")} · ${activeRunLabel(mainRun.status, t)}`}
                    className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full"
                  >
                    <Activity className="h-3.5 w-3.5 animate-pulse-soft" />
                  </span>
                ) : null}
              </button>

              <div className="mt-3">
                <div className="flex items-center justify-between px-3 py-1">
                  <button
                    type="button"
                    onClick={() => setShowArchived(false)}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#6B7280] dark:text-zinc-400"
                  >
                    {t("Side chats")}
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    data-testid="new-side-chat"
                    aria-label={t("New side chat")}
                    title={t("New side chat")}
                    onClick={onCreateSideThread}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#6B7280] transition hover:bg-white hover:text-[#111827] dark:hover:bg-white/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {threadsError ? (
                  <p className="mt-2 px-3 text-[11px] leading-4 text-red-600">
                    {threadsError}
                  </p>
                ) : null}

                <div data-testid="side-chat-list" className="mt-1 space-y-0.5">
                  {activeSideThreads.length > 0 ? (
                    activeSideThreads.map(renderItem)
                  ) : (
                    <p className="px-3 py-2 text-[11.5px] leading-5 text-[#9CA3AF]">
                      {needle
                        ? t("No Side Chats match your search.")
                        : t("Start a side chat")}
                    </p>
                  )}
                </div>

                {archivedSideThreads.length > 0 ? (
                  <div className="mt-3">
                    <button
                      type="button"
                      data-testid="toggle-archived-chats"
                      aria-expanded={showArchived}
                      onClick={() => setShowArchived((value) => !value)}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#9CA3AF] transition hover:bg-white/70 hover:text-[#4B5563]"
                    >
                      <span>
                        {t("Archived")} ({archivedSideThreads.length})
                      </span>
                      <span>{showArchived ? t("Hide") : t("Show")}</span>
                    </button>
                    {showArchived ? (
                      <div
                        data-testid="archived-side-chat-list"
                        className="mt-1 space-y-0.5"
                      >
                        {archivedSideThreads.map(renderItem)}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </aside>
      {!collapsed && (
        <button
          type="button"
          aria-label={t("Close navigation")}
          onClick={onClose}
          className="fixed inset-0 z-40 bg-zinc-950/15 backdrop-blur-[1px] md:hidden"
        />
      )}
    </>
  );
}
