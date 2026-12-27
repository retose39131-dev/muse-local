import { useState } from "react";
import type { ActiveRunSummary, ThreadDto } from "@muse/shared";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import { useContextMenu } from "../hooks/use-context-menu";
import { useThreadSearch } from "../hooks/use-thread-search";
import { ContextPanel } from "./common/context-panel";
import type { LibraryFilter } from "./views/library-view";
import { SidebarHeader } from "./sidebar/sidebar-header";
import { SidebarLibraryNav } from "./sidebar/sidebar-library-nav";
import { SidebarMainNav } from "./sidebar/sidebar-main-nav";
import {
  SidebarDeleteThreadDialog,
  SidebarOptionsMenu,
  SidebarThreadMenu,
} from "./sidebar/sidebar-menus";
import {
  SidebarThreadList,
  displayTitle,
} from "./sidebar/sidebar-thread-list";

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
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [localLibrarySearch, setLocalLibrarySearch] = useState("");
  const activeLibrarySearch = librarySearch ?? localLibrarySearch;
  const updateLibrarySearch = onLibrarySearchChange ?? setLocalLibrarySearch;
  const [deleteTarget, setDeleteTarget] = useState<ThreadDto | null>(null);
  const threadSearch = useThreadSearch(search);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [optionsPosition, setOptionsPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const threadMenu = useContextMenu<ThreadDto>();

  const activeRunByThread = new Map(
    activeRuns.map((run) => [run.threadId, run] as const),
  );
  const mainRun = activeRunByThread.get("main") ?? null;

  const needle = search.trim();
  const sourceThreads = needle.length > 0 ? threadSearch.results : threads;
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
          <SidebarHeader
            showOptions={!isLibrary}
            optionsLabel={t("Side chat options")}
            closeLabel={t("Collapse sidebar")}
            onToggleOptions={(trigger) => {
              const rect = trigger.getBoundingClientRect();
              setOptionsPosition((current) =>
                current ? null : { x: rect.left - 180, y: rect.bottom + 4 },
              );
            }}
            onClose={onClose}
          />
        }
      >
        {isLibrary ? (
          <SidebarLibraryNav
            libraryFilter={libraryFilter}
            onLibraryFilterChange={onLibraryFilterChange}
          />
        ) : (
          <>
            <SidebarMainNav
              activeView={activeView}
              activeThreadId={activeThreadId}
              mainRun={mainRun}
              onSelectMain={() => {
                onSelect("main");
                onSelectThread("main");
              }}
            />
            <div className="mt-2">
              <SidebarThreadList
                activeView={activeView}
                activeThreadId={activeThreadId}
                activeSideThreads={activeSideThreads}
                archivedSideThreads={archivedSideThreads}
                activeRunByThread={activeRunByThread}
                searching={threadSearch.searching}
                searchError={threadSearch.error}
                threadsError={threadsError}
                needle={needle}
                showArchived={showArchived}
                renamingId={renamingId}
                renameDraft={renameDraft}
                onShowArchivedChange={onShowArchivedChange}
                onCreateSideThread={onCreateSideThread}
                onSelectThread={onSelectThread}
                onMoreThread={(event, thread) =>
                  threadMenu.openFromElement(event.currentTarget, thread)
                }
                onContextMenuThread={(event, thread) =>
                  threadMenu.openAt(event, thread)
                }
                onRenameDraftChange={setRenameDraft}
                onRenameSubmit={commitRename}
                onRenameCancel={() => setRenamingId(null)}
              />
            </div>
          </>
        )}
      </ContextPanel>

      <SidebarOptionsMenu
        position={optionsPosition}
        keepPanelOpen={keepPanelOpen}
        showArchived={showArchived}
        onClose={() => setOptionsPosition(null)}
        onKeepPanelOpenChange={onKeepPanelOpenChange}
        onShowArchivedChange={onShowArchivedChange}
      />
      <SidebarThreadMenu
        position={threadMenu.menu?.position ?? null}
        thread={threadMenu.menu?.payload ?? null}
        onClose={threadMenu.close}
        onSelect={(id, thread) => {
          threadMenu.close();
          if (id === "pin") onTogglePinThread(thread.id, !thread.pinned);
          else if (id === "rename") startRename(thread);
          else if (id === "archive") onArchiveThread(thread.id, !thread.archived);
          else if (id === "delete") setDeleteTarget(thread);
        }}
      />
      <SidebarDeleteThreadDialog
        thread={deleteTarget}
        onConfirm={(thread) => {
          setDeleteTarget(null);
          onDeleteThread(thread.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
      {!collapsed && (
        <button
          type="button"
          aria-label={t("Close navigation")}
          onClick={onClose}
          className="fixed inset-0 z-40 bg-bg-scrim backdrop-blur-[1px] md:hidden"
        />
      )}
    </>
  );
}
