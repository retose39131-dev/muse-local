import { ExternalLink, Globe } from "lucide-react";
import type { MessageSourceItem } from "../../lib/message-sources";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { EmptyState } from "../ui/empty-state";
import { ModalDialog } from "../ui/modal-dialog";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";

export interface MessageSourcesDialogProps {
  sources: readonly MessageSourceItem[];
  loading: boolean;
  error: string | null;
  hasRunDetail: boolean;
  onOpenTaskDetail?: () => void;
  onClose: () => void;
}

/**
 * Pure presentational dialog displaying deduplicated external web sources
 * referenced in a reply or fetched during its Run.
 */
export function MessageSourcesDialog({
  sources,
  loading,
  error,
  hasRunDetail,
  onOpenTaskDetail,
  onClose,
}: MessageSourcesDialogProps) {
  const { t } = useI18n();
  return (
    <ModalDialog
      title={t("View sources")}
      size="md"
      onClose={onClose}
      testId="message-sources-dialog"
      panelClassName="flex max-h-[80vh] flex-col overflow-hidden p-5"
    >
      <DialogHeader
        title={t("View sources")}
        closeLabel={t("Close")}
        onClose={onClose}
        closeTestId="close-message-sources"
      />

      <div className="muse-scrollbar mt-4 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
        {error ? <AlertBanner tone="error">{t(error)}</AlertBanner> : null}

        {loading && sources.length === 0 ? (
          <div className="flex items-center gap-2 py-8 text-footnote text-text-secondary">
            <Spinner />
            <span>{t("Loading sources…")}</span>
          </div>
        ) : sources.length > 0 ? (
          <>
            <ul className="flex flex-col gap-2">
              {sources.map((source) => (
                <li key={source.url}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="message-source-item"
                    className="group flex items-start gap-3 rounded-16 border border-fill-divider bg-fill-secondary/60 px-3.5 py-2.5 transition-colors duration-150 hover:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-primary text-text-secondary">
                      <Globe className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body-muse font-medium text-text-primary group-hover:text-accent">
                        {source.title}
                      </p>
                      <p className="truncate text-caption-1 text-text-tertiary">
                        {source.host}
                      </p>
                      {source.snippet ? (
                        <p className="mt-1 line-clamp-2 text-caption-1 text-text-secondary">
                          {source.snippet}
                        </p>
                      ) : null}
                    </div>
                    <ExternalLink
                      className="mt-1 size-3.5 shrink-0 text-text-tertiary group-hover:text-accent"
                      aria-hidden="true"
                    />
                  </a>
                </li>
              ))}
            </ul>
            {loading ? (
              <div
                data-testid="message-sources-loading-more"
                className="flex items-center gap-2 px-1 py-1 text-caption-1 text-text-tertiary"
              >
                <Spinner />
                <span>{t("Loading sources…")}</span>
              </div>
            ) : null}
          </>
        ) : !error ? (
          <EmptyState
            icon={Globe}
            variant="dashed"
            testId="message-sources-empty"
            title={t("No external web sources")}
            description={t(
              "This reply did not cite or fetch external web pages.",
            )}
          />
        ) : null}
      </div>

      {hasRunDetail && onOpenTaskDetail ? (
        <>
          <Separator className="mt-4" />
          <div className="mt-3 flex justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="sources-open-task-detail"
              onClick={onOpenTaskDetail}
            >
              {t("Task details")}
            </Button>
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
