import type { MouseEvent } from "react";
import { Activity, Check, MoreHorizontal, Pin, X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface ChatListItemProps {
  threadId: string;
  title: string;
  active: boolean;
  pinned?: boolean;
  archived?: boolean;
  activeRunStatus?: string | null;
  activeRunPhrase?: string | null;
  unreadCount?: number;
  unreadLabel?: string;
  relativeTime: string;
  activityLabel?: string;
  renaming?: boolean;
  renameDraft?: string;
  renameLabel?: string;
  saveLabel?: string;
  cancelLabel?: string;
  moreLabel?: string;
  selectTestId?: string;
  onSelect: () => void;
  onMore?: (event: MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  onRenameDraftChange?: (value: string) => void;
  onRenameSubmit?: () => void;
  onRenameCancel?: () => void;
}

export function ChatListItem({
  threadId,
  title,
  active,
  pinned = false,
  archived = false,
  activeRunStatus = null,
  activeRunPhrase = null,
  unreadCount = 0,
  unreadLabel = "Unread",
  relativeTime,
  activityLabel,
  renaming = false,
  renameDraft = "",
  renameLabel = "Side chat title",
  saveLabel = "Save",
  cancelLabel = "Cancel",
  moreLabel = "More actions",
  selectTestId = "side-chat-select",
  onSelect,
  onMore,
  onContextMenu,
  onRenameDraftChange,
  onRenameSubmit,
  onRenameCancel,
}: ChatListItemProps) {
  const actionClass =
    "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated hover:text-text-primary";
  return (
    <div
      data-testid="side-chat-item"
      data-thread-id={threadId}
      data-pinned={pinned ? "true" : "false"}
      data-archived={archived ? "true" : "false"}
      data-active-run={activeRunStatus ? "true" : "false"}
      data-unread={unreadCount > 0 ? "true" : "false"}
      onContextMenu={onContextMenu}
      className={cn(
        "group flex h-9 items-center gap-0.5 rounded-12 px-1 text-subheadline transition-colors duration-150",
        active
          ? "bg-fill-secondary-elevated text-text-primary"
          : "text-text-primary hover:bg-fill-secondary-elevated",
      )}
    >
      {renaming ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onRenameSubmit?.();
          }}
          className="flex min-w-0 flex-1 items-center gap-1"
        >
          <input
            data-testid="side-chat-rename-input"
            autoFocus
            aria-label={renameLabel}
            value={renameDraft}
            maxLength={120}
            onChange={(event) => onRenameDraftChange?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onRenameCancel?.();
            }}
            className="min-w-0 flex-1 rounded-8 border border-fill-divider bg-fill-primary px-1.5 py-1 text-footnote text-text-primary outline-none focus:border-accent"
          />
          <button
            type="submit"
            data-testid="side-chat-rename-save"
            aria-label={saveLabel}
            className={actionClass}
          >
            <Check className="size-3.5" />
          </button>
          <button
            type="button"
            data-testid="side-chat-rename-cancel"
            aria-label={cancelLabel}
            onClick={onRenameCancel}
            className={actionClass}
          >
            <X className="size-3.5" />
          </button>
        </form>
      ) : (
        <>
          <button
            type="button"
            data-testid={selectTestId}
            onClick={onSelect}
            aria-current={active ? "page" : undefined}
            title={title}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-10 px-2 py-1.5 text-left"
          >
            {pinned ? (
              <Pin
                data-testid="side-chat-pinned-icon"
                className="size-3 shrink-0 fill-current text-text-secondary"
              />
            ) : null}
            <span
              data-testid="side-chat-title"
              className={cn(
                "truncate",
                unreadCount > 0 ? "font-semibold" : "text-subheadline-medium",
              )}
            >
              {title}
            </span>
            {unreadCount > 0 ? (
              <span
                data-testid="side-chat-unread-dot"
                aria-label={unreadLabel}
                className={cn(
                  "inline-flex size-1.5 shrink-0 rounded-full bg-accent",
                  !activeRunStatus && "ml-auto",
                )}
              />
            ) : null}
            {activeRunStatus ? (
              <span
                data-testid="side-chat-active-run"
                data-run-status={activeRunStatus}
                data-status-phrase={activeRunPhrase ?? ""}
                title={`${activityLabel ?? "Activity"} · ${activeRunPhrase ?? activeRunStatus}`}
                className="ml-auto inline-flex size-4 shrink-0 items-center justify-center rounded-full text-accent"
              >
                <Activity className="size-3.5 animate-pulse-soft" />
              </span>
            ) : null}
          </button>
          {activeRunStatus && activeRunPhrase ? (
            <span
              data-testid="side-chat-active-run-phrase"
              className="max-w-[72px] shrink-0 truncate text-caption-1 text-accent"
            >
              {activeRunPhrase}
            </span>
          ) : null}
          <span
            data-testid="side-chat-relative-time"
            className="shrink-0 text-caption-1 text-text-secondary opacity-80 transition-opacity duration-150 group-hover:opacity-100"
          >
            {relativeTime}
          </span>
          <button
            type="button"
            data-testid="side-chat-more"
            aria-label={moreLabel}
            title={moreLabel}
            onClick={(event) => {
              event.stopPropagation();
              onMore?.(event);
            }}
            className={cn(
              actionClass,
              active
                ? "opacity-100"
                : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>
        </>
      )}
    </div>
  );
}
