import { useRef, useState } from "react";
import {
  Activity,
  Archive,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Trash2,
} from "lucide-react";
import type {
  ActiveRunSummary,
  RunStatus,
  ThreadDto,
} from "@muse/shared";
import { useI18n } from "../lib/i18n";
import { activeRunPhrase } from "../lib/activity-status";
import type { ViewId } from "../lib/navigation";
import { formatRelativeShort } from "../lib/time";
import { cn } from "../lib/utils";
import { useContextMenu } from "../hooks/use-context-menu";
import { useThreadSearch } from "../hooks/use-thread-search";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { FloatingMenu, type FloatingMenuItem } from "./ui/floating-menu";
import { ChatListItem } from "./common/chat-list-item";
import { ContextPanel } from "./common/context-panel";
import type { LibraryFilter } from "./views/library-view";

interface SidebarProps {
  collapsed: boolean;
  activeView: ViewId;
  activeThreadId: string;
  threads: ThreadDto[];
  threadsError?: string | null;
  activeRuns: ActiveRunSummary[];
  keepPanelOpen: boolean;
  showArchived: boolean;
  onKeepPanelOpenChange: (value: boolean) => void;
  onShowArchivedChange: (value: boolean) => void;
  libraryFilter: LibraryFilter;
  librarySearch?: string;
  onLibraryFilterChange: (filter: LibraryFilter) => void;
  onLibrarySearchChange?: (value: string) => void;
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
  switch (status) {
    case "queued":
      return t("Queued");
    case "running":
      return t("Running");
    case "waiting_approval":
      return t("Waiting approval");
    case "waiting_takeover":
      return t("Waiting takeover");
    case "budget_exceeded":
      return t("Budget exceeded");
    case "paused":
      return t("Paused");
    case "completed":
      return t("Completed");
    case "failed":
      return t("Failed");
    case "cancelled":
      return t("Cancelled");
  }
}

export function Sidebar({
  collapsed,
  activeView,
  activeThreadId,
  threads,
  threadsError,
  activeRuns,
  keepPanelOpen,
  showArchived,
  onKeepPanelOpenChange,
  onShowArchivedChange,
  libraryFilter,
  librarySearch,
  onLibraryFilterChange,
  onLibrarySearchChange,
  onClose,
  onSelect,
  onSelectThread,
  onCreateSideThread,
  onRenameThread,
  onTogglePinThread,
  onArchiveThread,
  onDeleteThread,
}: SidebarProps) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState("");
  const [localLibrarySearch, setLocalLibrarySearch] = useState("");
  const activeLibrarySearch = librarySearch ?? localLibrarySearch;
  const updateLibrarySearch = onLibrarySearchChange ?? setLocalLibrarySearch;
  const [deleteTarget, setDeleteTarget] = useState<ThreadDto | null>(null);
  const threadSearch = useThreadSearch(search);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [optionsPosition, setOptionsPosition] = useState<{ x: number; y: number } | null>(null);
  const optionsButtonRef = useRef<HTMLButtonElement>(null);
  const threadMenu = useContextMenu<ThreadDto>();

  const activeRunByThread = new Map(
    activeRuns.map((run) => [run.threadId, run] as const),
  );
  const mainRun = activeRunByThread.get("main") ?? null;
  const mainRunPhrase = mainRun ? activeRunPhrase(mainRun) : null;

  const needle = search.trim();
  const serverSearchActive = needle.length > 0;
  const sourceThreads = serverSearchActive ? threadSearch.results : threads;
  const sideThreads = sourceThreads.filter((thread) => thread.kind === "side");
  const activeSideThreads = sideThreads.filter((thread) => !thread.archived);
  const archivedSideThreads = sideThreads.filter((thread) => thread.archived);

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

  const renderItem = (thread: ThreadDto) => {
    const active = activeView === "main" && activeThreadId === thread.id;
    const activeRun = activeRunByThread.get(thread.id);
    const activeRunStatus = activeRun?.status ?? null;
    const phrase = activeRun ? activeRunPhrase(activeRun) : null;
    return (
      <ChatListItem
        key={thread.id}
        threadId={thread.id}
        title={displayTitle(thread, t)}
        active={active}
        pinned={thread.pinned}
        archived={thread.archived}
        activeRunStatus={activeRunStatus}
        activeRunPhrase={phrase}
        unreadCount={thread.unreadCount}
        unreadLabel={t("Unread")}
        relativeTime={formatRelativeShort(thread.updatedAt, new Date(), locale)}
        activityLabel={t("Activity")}
        renaming={renamingId === thread.id}
        renameDraft={renameDraft}
        renameLabel={t("Side chat title")}
        saveLabel={t("Save side chat title")}
        cancelLabel={t("Cancel side chat rename")}
        moreLabel={t("More actions")}
        onSelect={() => onSelectThread(thread.id)}
        onMore={(event) => threadMenu.openFromElement(event.currentTarget, thread)}
        onContextMenu={(event) => threadMenu.openAt(event, thread)}
        onRenameDraftChange={setRenameDraft}
        onRenameSubmit={() => commitRename(thread)}
        onRenameCancel={() => setRenamingId(null)}
      />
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
        key={testId}
        type="button"
        data-testid={testId}
        onClick={() => onLibraryFilterChange(id)}
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-12 px-2 text-left text-body-muse transition-colors duration-150",
          active
            ? "bg-fill-secondary-elevated text-text-primary"
            : "text-text-primary hover:bg-fill-secondary",
        )}
      >
        <Icon className="size-5 shrink-0" strokeWidth={1.7} />
        <span className="truncate">{t(label)}</span>
      </button>
    );
  };

  const isLibrary = activeView === "library";

  return (
    <>
      <ContextPanel
        variant={isLibrary ? "library" : "chat"}
        collapsed={collapsed}
        ariaLabel={isLibrary ? t("Library") : t("Side Chats")}
        searchValue={isLibrary ? activeLibrarySearch : search}
        onSearchChange={isLibrary ? updateLibrarySearch : setSearch}
        searchPlaceholder={t("Search")}
        searchTestId={isLibrary ? "library-sidebar-search" : "side-chat-search"}
        searchAriaLabel={isLibrary ? t("Search") : t("Search side chats")}
        closeLabel={t("Collapse sidebar")}
        onClose={onClose}
        headerAction={
          <div className="flex shrink-0 items-center gap-0.5">
            {!isLibrary ? (
              <button
                ref={optionsButtonRef}
                type="button"
                data-testid="side-chat-options"
                aria-label={t("Side chat options")}
                title={t("Side chat options")}
                onClick={() => {
                  const rect = optionsButtonRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  setOptionsPosition(
                    optionsPosition
                      ? null
                      : { x: rect.left - 180, y: rect.bottom + 4 },
                  );
                }}
                className="inline-flex size-7 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
              >
                <MoreHorizontal className="size-4" />
              </button>
            ) : null}
            <button
              type="button"
              data-testid="sidebar-close"
              aria-label={t("Collapse sidebar")}
              title={t("Collapse sidebar")}
              onClick={onClose}
              className="inline-flex size-7 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        }
      >
        {isLibrary ? (
          <>
            <div className="flex flex-col gap-0.5 pt-1">
              <p className="px-2 py-1.5 text-subheadline-medium text-text-secondary">
                {t("Files")}
              </p>
              {libraryItem("web", "Spaces", Globe, "library-filter-web")}
              {libraryItem("documents", "Documents", FileText, "library-filter-documents")}
              {libraryItem("all", "All artifacts", LayoutGrid, "library-filter-all")}
            </div>
            <div className="mt-4 flex flex-col gap-0.5">
              <p className="px-2 py-1.5 text-subheadline-medium text-text-secondary">
                {t("Media")}
              </p>
              {libraryItem("images", "Images", ImageIcon, "library-filter-images")}
              {libraryItem("videos", "Videos", Film, "library-filter-videos")}
              {libraryItem("podcasts", "Podcasts", Mic, "library-filter-podcasts")}
            </div>
            <div className="mt-auto pt-3">
              <button
                type="button"
                data-testid="library-system-files"
                onClick={() => onLibraryFilterChange("system")}
                className={cn(
                  "flex h-9 w-full items-center gap-2 rounded-12 px-2 text-left text-body-muse transition-colors duration-150",
                  libraryFilter === "system"
                    ? "bg-fill-secondary-elevated text-text-primary"
                    : "text-text-primary hover:bg-fill-secondary",
                )}
              >
                <FolderOpen className="size-5 shrink-0" strokeWidth={1.7} />
                {t("System files")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-1 flex flex-col gap-0.5">
              <button
                type="button"
                data-testid="nav-main"
                data-active-run={mainRun ? "true" : "false"}
                onClick={() => {
                  onSelect("main");
                  onSelectThread("main");
                }}
                aria-current={
                  activeView === "main" && activeThreadId === "main"
                    ? "page"
                    : undefined
                }
                className={cn(
                  "flex h-9 w-full items-center gap-2 rounded-12 px-2 text-left text-subheadline-medium transition-colors duration-150",
                  activeView === "main" && activeThreadId === "main"
                    ? "bg-fill-secondary-elevated text-text-primary"
                    : "text-text-primary hover:bg-fill-secondary",
                )}
              >
                <span className="truncate">{t("Main chat")}</span>
                {mainRun ? (
                  <span className="ml-auto flex min-w-0 items-center gap-1">
                    <span
                      data-testid="main-active-run-phrase"
                      className="max-w-[98px] truncate text-caption-1 text-accent"
                    >
                      {mainRunPhrase}
                    </span>
                    <span
                      data-testid="main-active-run"
                      data-run-status={mainRun.status}
                      data-status-phrase={mainRunPhrase ?? ""}
                      title={`${t("Activity")} · ${mainRunPhrase ?? ""} · ${activeRunLabel(mainRun.status, t)}`}
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full"
                    >
                      <Activity className="size-3.5 animate-pulse-soft" />
                    </span>
                  </span>
                ) : null}
              </button>
            </div>

            <div className="mt-2">
              <div className="flex h-9 items-center justify-between px-2">
                <button
                  type="button"
                  onClick={() => onShowArchivedChange(false)}
                  className="text-left text-subheadline text-text-secondary"
                >
                  {t("Side chats")}
                </button>
                <button
                  type="button"
                  data-testid="new-side-chat"
                  aria-label={t("New side chat")}
                  title={t("New side chat")}
                  onClick={onCreateSideThread}
                  className="inline-flex size-6 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
                >
                  <Plus className="size-4" />
                </button>
              </div>

              {threadsError ? (
                <p className="mt-2 px-2 text-caption-1 leading-4 text-text-destructive">
                  {threadsError}
                </p>
              ) : null}

              <div data-testid="side-chat-list" className="flex flex-col gap-0.5">
                {threadSearch.searching && activeSideThreads.length === 0 ? (
                  <p
                    data-testid="side-chat-search-loading"
                    className="px-2 py-2 text-footnote leading-5 text-text-tertiary"
                  >
                    {t("Searching…")}
                  </p>
                ) : activeSideThreads.length > 0 ? (
                  activeSideThreads.map(renderItem)
                ) : (
                  <p className="px-2 py-2 text-footnote leading-5 text-text-tertiary">
                    {needle
                      ? t("No Side Chats match your search.")
                      : t("Start a side chat")}
                  </p>
                )}
              </div>
              {threadSearch.error ? (
                <p className="mt-2 px-2 text-caption-1 leading-4 text-text-destructive">
                  {threadSearch.error}
                </p>
              ) : null}

              {archivedSideThreads.length > 0 ? (
                <div className="mt-3">
                  <button
                    type="button"
                    data-testid="toggle-archived-chats"
                    aria-expanded={showArchived}
                    onClick={() => onShowArchivedChange(!showArchived)}
                    className="flex h-8 w-full items-center justify-between rounded-10 px-2 text-caption-1 text-text-secondary transition-colors duration-150 hover:bg-fill-secondary"
                  >
                    <span>
                      {t("Archived")} ({archivedSideThreads.length})
                    </span>
                    <span>{showArchived ? t("Hide") : t("Show")}</span>
                  </button>
                  {showArchived ? (
                    <div
                      data-testid="archived-side-chat-list"
                      className="mt-1 flex flex-col gap-0.5"
                    >
                      {archivedSideThreads.map(renderItem)}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </>
        )}
      </ContextPanel>

      <FloatingMenu
        position={optionsPosition}
        testId="side-chat-options-menu"
        onClose={() => setOptionsPosition(null)}
        items={[
          {
            id: "keep-panel",
            label: t("保持显示聊天面板"),
            testId: "side-chat-options-keep",
          },
          {
            id: "show-archived",
            label: showArchived
              ? t("隐藏已归档的聊天")
              : t("显示已归档的聊天"),
            testId: "side-chat-options-archived",
          },
        ]}
        onSelect={(id) => {
          setOptionsPosition(null);
          if (id === "keep-panel") onKeepPanelOpenChange(!keepPanelOpen);
          if (id === "show-archived") onShowArchivedChange(!showArchived);
        }}
      />

      <FloatingMenu
        position={threadMenu.menu?.position ?? null}
        items={(() => {
          const thread = threadMenu.menu?.payload;
          if (!thread) return [] as FloatingMenuItem[];
          return [
            {
              id: "pin",
              label: thread.pinned ? t("取消置顶") : t("置顶"),
              icon: Pin,
              testId: "side-chat-menu-pin",
            },
            {
              id: "rename",
              label: t("重命名"),
              icon: Pencil,
              testId: "side-chat-menu-rename",
            },
            {
              id: "archive",
              label: thread.archived ? t("取消归档") : t("归档"),
              icon: Archive,
              testId: "side-chat-menu-archive",
            },
            {
              id: "delete",
              label: t("删除"),
              icon: Trash2,
              danger: true,
              testId: "side-chat-menu-delete",
            },
          ];
        })()}
        onClose={threadMenu.close}
        onSelect={(id) => {
          const thread = threadMenu.menu?.payload;
          threadMenu.close();
          if (!thread) return;
          if (id === "pin") onTogglePinThread(thread.id, !thread.pinned);
          else if (id === "rename") startRename(thread);
          else if (id === "archive") onArchiveThread(thread.id, !thread.archived);
          else if (id === "delete") setDeleteTarget(thread);
        }}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("Delete Side Chat?")}
        description={
          deleteTarget
            ? t(
                "This permanently deletes {name}. This action cannot be undone.",
                { name: displayTitle(deleteTarget, t) },
              )
            : undefined
        }
        confirmLabel={t("Delete")}
        cancelLabel={t("Cancel")}
        onConfirm={() => {
          if (!deleteTarget) return;
          const targetId = deleteTarget.id;
          setDeleteTarget(null);
          onDeleteThread(targetId);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
      {!collapsed && (
        <button
          type="button"
          aria-label={t("Close navigation")}
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/15 backdrop-blur-[1px] md:hidden"
        />
      )}
    </>
  );
}
