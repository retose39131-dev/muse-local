import type { MouseEvent } from "react";
import { Plus } from "lucide-react";
import type { ActiveRunSummary, RunStatus, ThreadDto } from "@muse/shared";
import { activeRunPhrase } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { formatRelativeShort } from "../../lib/time";
import { ChatListItem } from "../common/chat-list-item";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";

export function displayTitle(
  thread: ThreadDto,
  t: (s: string) => string,
): string {
  const title = thread.title?.trim();
  if (!title || title === "New side chat") return t("New side chat");
  return title;
}

export function activeRunLabel(
  status: RunStatus,
  t: (s: string) => string,
): string {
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

export interface SidebarThreadListProps {
  activeView: ViewId;
  activeThreadId: string;
  activeSideThreads: ThreadDto[];
  archivedSideThreads: ThreadDto[];
  activeRunByThread: Map<string, ActiveRunSummary>;
  searching: boolean;
  searchError: string | null;
  threadsError?: string | null;
  needle: string;
  showArchived: boolean;
  renamingId: string | null;
  renameDraft: string;
  onShowArchivedChange: (value: boolean) => void;
  onCreateSideThread: () => void;
  onSelectThread: (threadId: string) => void;
  onMoreThread: (
    event: MouseEvent<HTMLButtonElement>,
    thread: ThreadDto,
  ) => void;
  onContextMenuThread: (
    event: MouseEvent<HTMLDivElement>,
    thread: ThreadDto,
  ) => void;
  onRenameDraftChange: (value: string) => void;
  onRenameSubmit: (thread: ThreadDto) => void;
  onRenameCancel: () => void;
}

/**
 * Presentational Side Chat collection: header controls, active rows, search
 * states, archived toggle and row-level rename/context-menu affordances.
 */
export function SidebarThreadList({
  activeView,
  activeThreadId,
  activeSideThreads,
  archivedSideThreads,
  activeRunByThread,
  searching,
  searchError,
  threadsError,
  needle,
  showArchived,
  renamingId,
  renameDraft,
  onShowArchivedChange,
  onCreateSideThread,
  onSelectThread,
  onMoreThread,
  onContextMenuThread,
  onRenameDraftChange,
  onRenameSubmit,
  onRenameCancel,
}: SidebarThreadListProps) {
  const { t, locale } = useI18n();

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
        onMore={(event) => onMoreThread(event, thread)}
        onContextMenu={(event) => onContextMenuThread(event, thread)}
        onRenameDraftChange={onRenameDraftChange}
        onRenameSubmit={() => onRenameSubmit(thread)}
        onRenameCancel={onRenameCancel}
      />
    );
  };

  return (
    <>
      <div className="flex h-9 items-center justify-between px-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onShowArchivedChange(false)}
          className="h-auto rounded-none px-0 text-subheadline text-text-secondary hover:bg-transparent hover:text-text-primary"
        >
          {t("Side chats")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="new-side-chat"
          aria-label={t("New side chat")}
          title={t("New side chat")}
          onClick={onCreateSideThread}
        >
          <Plus data-icon="inline-start" />
        </Button>
      </div>

      {threadsError ? (
        <AlertBanner tone="error" className="mt-2">
          {threadsError}
        </AlertBanner>
      ) : null}

      <div data-testid="side-chat-list" className="flex flex-col gap-0.5">
        {searching && activeSideThreads.length === 0 ? (
          <p
            data-testid="side-chat-search-loading"
            className="px-2 py-2 text-footnote leading-5 text-text-tertiary"
          >
            {t("Searching…")}
          </p>
        ) : activeSideThreads.length > 0 ? (
          activeSideThreads.map(renderItem)
        ) : (
          <EmptyState
            testId="side-chat-empty"
            className="px-2 py-3"
            title={
              needle
                ? t("No Side Chats match your search.")
                : t("Start a side chat")
            }
          />
        )}
      </div>
      {searchError ? (
        <AlertBanner tone="error" className="mt-2">
          {searchError}
        </AlertBanner>
      ) : null}

      {archivedSideThreads.length > 0 ? (
        <div className="mt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="toggle-archived-chats"
            aria-expanded={showArchived}
            onClick={() => onShowArchivedChange(!showArchived)}
            className="h-8 w-full justify-between rounded-10 px-2 text-caption-1 text-text-secondary"
          >
            <span>
              {t("Archived")} ({archivedSideThreads.length})
            </span>
            <span>{showArchived ? t("Hide") : t("Show")}</span>
          </Button>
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
    </>
  );
}
