import { ArrowLeft, MessageSquare, PenLine } from "lucide-react";
import type { EmailInboxItem } from "../../lib/email-inbox";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

export interface EmailInboxDetailProps {
  item: EmailInboxItem;
  detailLoading: boolean;
  detailError?: string | null;
  detailLoadingLabel: string;
  detailErrorLabel: string;
  redactedNoticeFallbackLabel: string;
  recipientsLabel: string;
  ccLabel: string;
  backLabel: string;
  discussLabel: string;
  draftReplyLabel: string;
  onBack: () => void;
  onDiscuss?: (item: EmailInboxItem) => void;
  onDraftReply?: (item: EmailInboxItem) => void;
}

/** Pure presentational detail view for a selected email message. */
export function EmailInboxDetail({
  item,
  detailLoading,
  detailError,
  detailLoadingLabel,
  detailErrorLabel,
  redactedNoticeFallbackLabel,
  recipientsLabel,
  ccLabel,
  backLabel,
  discussLabel,
  draftReplyLabel,
  onBack,
  onDiscuss,
  onDraftReply,
}: EmailInboxDetailProps) {
  return (
    <div data-testid="email-inbox-detail" className="mt-3 flex flex-col gap-3">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="email-detail-back"
          className="-ml-2"
          onClick={onBack}
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          {backLabel}
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <span
            data-testid="email-detail-sender"
            className="min-w-0 flex-1 truncate text-footnote-medium text-text-primary"
          >
            {item.sender}
          </span>
          <span
            data-testid="email-detail-time"
            className="shrink-0 text-caption-1 text-text-secondary"
          >
            {item.time}
          </span>
        </div>
        <h4
          data-testid="email-detail-subject"
          className="text-subheadline-medium text-text-primary"
        >
          {item.subject}
        </h4>
        {item.to || item.cc ? (
          <p
            data-testid="email-detail-to"
            className="break-words text-caption-1 text-text-secondary"
          >
            {item.to ? `${recipientsLabel}: ${item.to}` : null}
            {item.to && item.cc ? " · " : null}
            {item.cc ? `${ccLabel}: ${item.cc}` : null}
          </p>
        ) : null}
      </div>
      {item.redacted ? (
        <AlertBanner tone="info" testId="email-detail-redacted-notice">
          {item.redactionNotice || redactedNoticeFallbackLabel}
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
          role="status"
          aria-busy="true"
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
        {item.body || item.preview}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          data-testid="email-detail-discuss"
          onClick={() => onDiscuss?.(item)}
        >
          <MessageSquare data-icon="inline-start" aria-hidden="true" />
          {discussLabel}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="email-detail-draft-reply"
          onClick={() => onDraftReply?.(item)}
        >
          <PenLine data-icon="inline-start" aria-hidden="true" />
          {draftReplyLabel}
        </Button>
      </div>
    </div>
  );
}
