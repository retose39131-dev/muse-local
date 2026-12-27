import { useState } from "react";
import {
  ArrowLeft,
  Mail,
  MessageSquare,
  PenLine,
  RefreshCw,
  Settings,
} from "lucide-react";
import type { EmailInboxItem } from "../../lib/email-inbox";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { IconButton } from "../ui/icon-button";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";

export type { EmailInboxItem };

export interface EmailInboxPanelProps {
  title: string;
  settingsLabel: string;
  loading?: boolean;
  refreshing?: boolean;
  connected?: boolean;
  items?: EmailInboxItem[];
  selectedId?: string | null;
  detailLoading?: boolean;
  detailError?: string | null;
  detailLoadingLabel?: string;
  detailErrorLabel?: string;
  redactedNoticeFallbackLabel?: string;
  recipientsLabel?: string;
  ccLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  connectLabel?: string;
  backLabel?: string;
  discussLabel?: string;
  draftReplyLabel?: string;
  error?: string | null;
  refreshLabel?: string;
  onRefresh?: () => void;
  onConnect?: () => void;
  onSelectItem?: (item: EmailInboxItem) => void;
  onBack?: () => void;
  onDiscuss?: (item: EmailInboxItem) => void;
  onDraftReply?: (item: EmailInboxItem) => void;
  onOpenSettings?: () => void;
}

export function EmailInboxPanel({
  title,
  settingsLabel,
  loading = false,
  refreshing = false,
  connected = true,
  items = [],
  selectedId,
  detailLoading = false,
  detailError,
  detailLoadingLabel = "Loading email body…",
  detailErrorLabel = "Unable to load full email. Showing the preview instead.",
  redactedNoticeFallbackLabel = "Sentinel redacted sensitive content from this email.",
  recipientsLabel = "Recipients",
  ccLabel = "Cc",
  emptyTitle,
  emptyDescription,
  connectLabel,
  backLabel = "Back",
  discussLabel = "Discuss with Muse",
  draftReplyLabel = "Draft reply",
  error,
  refreshLabel,
  onRefresh,
  onConnect,
  onSelectItem,
  onBack,
  onDiscuss,
  onDraftReply,
  onOpenSettings,
}: EmailInboxPanelProps) {
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  );
  const selectionControlled = selectedId !== undefined;
  const activeSelectedId = selectionControlled ? selectedId : internalSelectedId;
  const selectedItem = connected
    ? items.find((item) => item.id === activeSelectedId) ?? null
    : null;

  const handleSelectItem = (item: EmailInboxItem) => {
    if (!selectionControlled) setInternalSelectedId(item.id);
    onSelectItem?.(item);
  };

  const handleBack = () => {
    if (!selectionControlled) setInternalSelectedId(null);
    onBack?.();
  };

  return (
    <section data-testid="email-inbox-panel" className="flex flex-col">
      <div className="flex items-center gap-1.5">
        <h3 className="text-title-3-medium text-text-primary">{title}</h3>
        <div className="ml-auto flex items-center gap-0.5">
          {onRefresh ? (
            <IconButton
              icon={RefreshCw}
              label={refreshLabel ?? title}
              size={32}
              disabled={refreshing || loading}
              testId="drawer-email-refresh"
              onClick={onRefresh}
            />
          ) : null}
          <IconButton
            icon={Settings}
            label={settingsLabel}
            size={32}
            testId="drawer-email-settings"
            onClick={onOpenSettings}
          />
        </div>
      </div>

      {error ? (
        <AlertBanner tone="error" className="mt-3">
          {error}
        </AlertBanner>
      ) : null}

      {loading ? (
        <div className="mt-3 flex flex-col gap-4">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      ) : !connected ? (
        <EmptyState
          testId="email-inbox-disconnected"
          icon={Mail}
          title={emptyTitle}
          description={emptyDescription}
          action={
            onConnect ? (
              <Button
                type="button"
                data-testid="email-inbox-connect"
                size="sm"
                onClick={onConnect}
              >
                {connectLabel}
              </Button>
            ) : undefined
          }
        />
      ) : selectedItem ? (
        <div
          data-testid="email-inbox-detail"
          className="mt-3 flex flex-col gap-3"
        >
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="email-detail-back"
              className="-ml-2"
              onClick={handleBack}
            >
              <ArrowLeft data-icon="inline-start" />
              {backLabel}
            </Button>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-start justify-between gap-2">
              <span
                data-testid="email-detail-sender"
                className="min-w-0 flex-1 truncate text-footnote-medium text-text-primary"
              >
                {selectedItem.sender}
              </span>
              <span
                data-testid="email-detail-time"
                className="shrink-0 text-caption-1 text-text-secondary"
              >
                {selectedItem.time}
              </span>
            </div>
            <h4
              data-testid="email-detail-subject"
              className="text-subheadline-medium text-text-primary"
            >
              {selectedItem.subject}
            </h4>
            {selectedItem.to || selectedItem.cc ? (
              <p
                data-testid="email-detail-to"
                className="break-words text-caption-1 text-text-secondary"
              >
                {selectedItem.to
                  ? `${recipientsLabel}: ${selectedItem.to}`
                  : null}
                {selectedItem.to && selectedItem.cc ? " · " : null}
                {selectedItem.cc ? `${ccLabel}: ${selectedItem.cc}` : null}
              </p>
            ) : null}
          </div>
          {selectedItem.redacted ? (
            <AlertBanner tone="info" testId="email-detail-redacted-notice">
              {selectedItem.redactionNotice || redactedNoticeFallbackLabel}
            </AlertBanner>
          ) : null}
          {detailError ? (
            <AlertBanner tone="error" testId="email-detail-error">
              <span>{detailErrorLabel}</span>
              <span className="mt-1 block text-caption-1 opacity-80">
                {detailError}
              </span>
            </AlertBanner>
          ) : null}
          {detailLoading ? (
            <div
              data-testid="email-detail-loading"
              className="flex items-center gap-2 text-caption-1 text-text-secondary"
            >
              <Spinner size="sm" />
              <span>{detailLoadingLabel}</span>
            </div>
          ) : null}
          <p
            data-testid="email-detail-body"
            className="whitespace-pre-wrap break-words text-footnote leading-5 text-text-secondary"
          >
            {selectedItem.body || selectedItem.preview}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="email-detail-discuss"
              onClick={() => onDiscuss?.(selectedItem)}
            >
              <MessageSquare data-icon="inline-start" />
              {discussLabel}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="email-detail-draft-reply"
              onClick={() => onDraftReply?.(selectedItem)}
            >
              <PenLine data-icon="inline-start" />
              {draftReplyLabel}
            </Button>
          </div>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          testId="email-inbox-empty"
          icon={Mail}
          title={emptyTitle}
          className="py-8"
        />
      ) : (
        <ul className="mt-3 flex flex-col gap-0.5">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                data-testid="email-inbox-item"
                onClick={() => handleSelectItem(item)}
                className="flex w-full flex-col gap-0.5 rounded-10 p-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
              >
                <span className="flex items-center gap-2 text-footnote-medium text-text-primary">
                  <span className="min-w-0 flex-1 truncate">{item.sender}</span>
                  <span className="shrink-0 text-caption-1 text-text-secondary">
                    {item.time}
                  </span>
                </span>
                <span className="truncate text-footnote text-text-primary">
                  {item.subject}
                </span>
                <span className="line-clamp-2 text-caption-1 leading-4 text-text-secondary">
                  {item.preview}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
