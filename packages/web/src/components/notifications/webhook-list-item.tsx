import { Pencil, RefreshCw, Send, Trash2 } from "lucide-react";
import type { WebhookDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

export interface WebhookListItemProps {
  webhook: WebhookDto;
  busy: string | null;
  onEdit: (webhook: WebhookDto) => void;
  onToggle: (webhook: WebhookDto) => void | Promise<void>;
  onTest: (webhook: WebhookDto) => void | Promise<void>;
  onDelete: (webhook: WebhookDto) => void | Promise<void>;
}

/** Presentational row card for a configured notification webhook. */
export function WebhookListItem({
  webhook,
  busy,
  onEdit,
  onToggle,
  onTest,
  onDelete,
}: WebhookListItemProps) {
  const { t } = useI18n();
  const testing = busy === `test-${webhook.id}`;
  const toggling = busy === `toggle-${webhook.id}`;
  const deleting = busy === `delete-${webhook.id}`;

  return (
    <li
      data-testid="webhook-card"
      data-webhook-id={webhook.id}
      data-enabled={webhook.enabled ? "true" : "false"}
      className="rounded-12 border border-fill-divider bg-fill-primary p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-subheadline-emphasized text-text-primary">
          {webhook.name}
        </span>
        <Badge tone={webhook.enabled ? "success" : "neutral"} size="sm">
          {t(webhook.enabled ? "Enabled" : "Paused")}
        </Badge>
        {webhook.headerNames.length > 0 ? (
          <span className="text-caption-2 text-text-tertiary">
            {t("Vault headers:")} {webhook.headerNames.join(", ")}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="webhook-test"
            aria-busy={testing}
            disabled={busy !== null}
            onClick={() => void onTest(webhook)}
          >
            {testing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Send data-icon="inline-start" />
            )}
            {t("Test")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="webhook-edit"
            disabled={busy !== null}
            onClick={() => onEdit(webhook)}
          >
            <Pencil data-icon="inline-start" />
            {t("Edit")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="webhook-toggle"
            aria-busy={toggling}
            disabled={busy !== null}
            onClick={() => void onToggle(webhook)}
          >
            {toggling ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            {t(webhook.enabled ? "Pause" : "Enable")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="webhook-delete"
            aria-label={t("Delete")}
            aria-busy={deleting}
            disabled={busy !== null}
            onClick={() => void onDelete(webhook)}
          >
            {deleting ? <Spinner /> : <Trash2 />}
          </Button>
        </div>
      </div>
      <p className="mt-1 break-all font-mono text-caption-1 text-text-secondary">
        {webhook.url}
      </p>
      {webhook.template ? (
        <p className="mt-1 break-all rounded-8 bg-fill-secondary px-2 py-1 font-mono text-caption-2 text-text-secondary">
          {webhook.template}
        </p>
      ) : null}
    </li>
  );
}
