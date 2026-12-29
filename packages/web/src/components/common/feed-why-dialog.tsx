import type { FeedPostProvenanceDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { Skeleton } from "../ui/skeleton";

export interface FeedWhyDialogProps {
  open: boolean;
  postTitle: string;
  provenance: FeedPostProvenanceDto | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

export function FeedWhyDialog({
  open,
  postTitle,
  provenance,
  loading,
  error,
  onClose,
}: FeedWhyDialogProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <ModalDialog
      title={t("Why I created this")}
      size="md"
      onClose={onClose}
      testId="feed-why-dialog"
      panelClassName="max-w-[512px] p-6"
    >
      <DialogHeader
        title={t("Why I created this")}
        closeLabel={t("Close")}
        onClose={onClose}
        closeTestId="feed-why-close"
      />
      <p className="mt-2 text-body-muse text-text-secondary">{postTitle}</p>
      {loading ? (
        <div
          data-testid="feed-why-loading"
          role="status"
          aria-busy="true"
          aria-label={t("Loading…")}
          className="mt-4 flex flex-col gap-3"
        >
          <Skeleton className="h-16 w-full rounded-16" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        </div>
      ) : error ? (
        <AlertBanner tone="error" className="mt-4">
          {error}
        </AlertBanner>
      ) : provenance ? (
        <div className="mt-4 flex flex-col gap-3">
          <p
            data-testid="feed-why-explanation"
            className="rounded-16 bg-fill-secondary p-3 text-body-muse text-text-primary"
          >
            {provenance.explanation}
          </p>
          <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-footnote">
            {provenance.source ? (
              <>
                <dt className="text-text-secondary">{t("Source")}</dt>
                <dd className="text-text-primary">{provenance.source}</dd>
              </>
            ) : null}
            {provenance.category ? (
              <>
                <dt className="text-text-secondary">{t("Category")}</dt>
                <dd className="text-text-primary">{provenance.category}</dd>
              </>
            ) : null}
            {provenance.tags.length > 0 ? (
              <>
                <dt className="text-text-secondary">{t("Tags")}</dt>
                <dd className="flex flex-wrap gap-1">
                  {provenance.tags.map((tag) => (
                    <Badge key={tag} tone="neutral">
                      #{tag}
                    </Badge>
                  ))}
                </dd>
              </>
            ) : null}
            {provenance.routineName ? (
              <>
                <dt className="text-text-secondary">{t("Routine")}</dt>
                <dd className="text-text-primary">{provenance.routineName}</dd>
              </>
            ) : null}
            {provenance.goalTitle ? (
              <>
                <dt className="text-text-secondary">{t("Goal")}</dt>
                <dd className="text-text-primary">{provenance.goalTitle}</dd>
              </>
            ) : null}
            {provenance.runTitle ? (
              <>
                <dt className="text-text-secondary">{t("Run")}</dt>
                <dd className="text-text-primary">{provenance.runTitle}</dd>
              </>
            ) : null}
            {provenance.threadTitle ? (
              <>
                <dt className="text-text-secondary">{t("Thread")}</dt>
                <dd className="text-text-primary">{provenance.threadTitle}</dd>
              </>
            ) : null}
          </dl>
          <div className="mt-1 flex justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
            >
              {t("Close")}
            </Button>
          </div>
        </div>
      ) : null}
    </ModalDialog>
  );
}
