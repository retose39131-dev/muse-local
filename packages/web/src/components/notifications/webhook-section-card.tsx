import type { FormEvent } from "react";
import { Webhook } from "lucide-react";
import type { WebhookDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Card } from "../ui/card";
import {
  WebhookForm,
  type WebhookFormModel,
  type WebhookFormProps,
} from "./webhook-form";
import {
  WebhookListItem,
  type WebhookListItemProps,
} from "./webhook-list-item";

export {
  WebhookForm,
  WebhookListItem,
  type WebhookFormModel,
  type WebhookFormProps,
  type WebhookListItemProps,
};

export interface WebhookActionsModel {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onEdit: (webhook: WebhookDto) => void;
  onCancelEdit: () => void;
  onToggle: (webhook: WebhookDto) => void | Promise<void>;
  onTest: (webhook: WebhookDto) => void | Promise<void>;
  onDelete: (webhook: WebhookDto) => void | Promise<void>;
}

export interface WebhookSectionCardProps {
  webhooks: WebhookDto[];
  busy: string | null;
  form: WebhookFormModel;
  actions: WebhookActionsModel;
}

/** Presentational generic webhook configuration and list card. */
export function WebhookSectionCard({
  webhooks,
  busy,
  form,
  actions,
}: WebhookSectionCardProps) {
  const { t } = useI18n();

  return (
    <Card variant="grouped" className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Webhook aria-hidden="true" className="size-4 text-text-tertiary" />
        <h3 className="text-body-emphasized text-text-primary">
          {t("Generic webhooks")}
        </h3>
        <span className="ml-auto text-caption-2 text-text-tertiary">
          {t("Bark · ntfy · Pushover · custom")}
        </span>
      </div>
      <p className="mt-1 text-footnote text-text-secondary">
        {t("Every notification is POSTed as JSON with")}{" "}
        <code className="font-mono">title</code>,{" "}
        <code className="font-mono">body</code>,{" "}
        <code className="font-mono">deepLink</code>,{" "}
        {t("and compatibility aliases")} (
        <code className="font-mono">message</code>,{" "}
        <code className="font-mono">url</code>,{" "}
        <code className="font-mono">click</code>).{" "}
        {t(
          "Optionally customize the body template and encrypt auth headers in the Vault.",
        )}
      </p>

      <WebhookForm
        busy={busy}
        form={form}
        onSubmit={actions.onSubmit}
        onCancelEdit={actions.onCancelEdit}
      />

      {webhooks.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2" data-testid="webhook-list">
          {webhooks.map((webhook) => (
            <WebhookListItem
              key={webhook.id}
              webhook={webhook}
              busy={busy}
              onEdit={actions.onEdit}
              onToggle={actions.onToggle}
              onTest={actions.onTest}
              onDelete={actions.onDelete}
            />
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
