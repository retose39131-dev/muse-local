import type { FormEvent } from "react";
import { Pencil, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
import type { WebhookDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FormField,
} from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export interface WebhookFormModel {
  editingId: string | null;
  editingHeaderNames: string[];
  name: string;
  onNameChange: (value: string) => void;
  url: string;
  onUrlChange: (value: string) => void;
  template: string;
  onTemplateChange: (value: string) => void;
  headersText: string;
  onHeadersTextChange: (value: string) => void;
  clearHeaders: boolean;
  onClearHeadersChange: (value: boolean) => void;
}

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
  const {
    editingId,
    editingHeaderNames,
    name,
    onNameChange,
    url,
    onUrlChange,
    template,
    onTemplateChange,
    headersText,
    onHeadersTextChange,
    clearHeaders,
    onClearHeadersChange,
  } = form;
  const submitting = busy === "create-webhook" || busy === "update-webhook";
  const clearHeadersDisabled = headersText.trim().length > 0 || busy !== null;

  return (
    <Card variant="glass" className="mt-4 p-4">
      <div className="flex items-center gap-2">
        <Webhook className="size-4 text-text-tertiary" />
        <h3 className="text-[13.5px] font-semibold text-text-primary">
          {t("Generic webhooks")}
        </h3>
        <span className="ml-auto text-[10.5px] text-text-tertiary">
          {t("Bark · ntfy · Pushover · custom")}
        </span>
      </div>
      <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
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

      <form
        data-testid="webhook-form"
        data-editing={editingId ? "true" : "false"}
        aria-busy={submitting}
        onSubmit={(event) => void actions.onSubmit(event)}
        className="mt-3"
      >
        <FieldGroup columns={2} className="gap-2">
          <FormField
            label={t("Webhook name")}
            htmlFor="webhook-name-input"
          >
            <Input
              id="webhook-name-input"
              data-testid="webhook-name-input"
              value={name}
              disabled={busy !== null}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder={t("Name (e.g. Bark phone)")}
              className="h-9 rounded-xl text-[12.5px]"
            />
          </FormField>
          <FormField label={t("Webhook URL")} htmlFor="webhook-url-input">
            <Input
              id="webhook-url-input"
              data-testid="webhook-url-input"
              value={url}
              disabled={busy !== null}
              onChange={(event) => onUrlChange(event.target.value)}
              placeholder="https://api.day.app/your-key"
              className="h-9 rounded-xl font-mono text-[12px]"
            />
          </FormField>
          <FormField
            label={t("Webhook body template")}
            htmlFor="webhook-template-input"
            className="sm:col-span-2"
          >
            <Textarea
              id="webhook-template-input"
              data-testid="webhook-template-input"
              value={template}
              disabled={busy !== null}
              onChange={(event) => onTemplateChange(event.target.value)}
              placeholder={`${t("Optional template")}: {"title":"{{title}}","body":"{{body}}","url":"{{deepLink}}"}`}
              rows={2}
              className="font-mono text-[11.5px]"
            />
          </FormField>
          <FormField
            label={t("Webhook auth headers")}
            htmlFor="webhook-headers-input"
            className="sm:col-span-2"
          >
            <Textarea
              id="webhook-headers-input"
              data-testid="webhook-headers-input"
              value={headersText}
              disabled={busy !== null}
              onChange={(event) => onHeadersTextChange(event.target.value)}
              placeholder={"Authorization: Bearer secret-token\nX-Custom: value"}
              rows={2}
              className="font-mono text-[11.5px]"
            />
          </FormField>
          {editingId && editingHeaderNames.length > 0 ? (
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <p className="text-[11.5px] text-text-secondary">
                {t("Saved Vault headers: {headers} — leave blank to keep them.", {
                  headers: editingHeaderNames.join(", "),
                })}
              </p>
              <Field
                orientation="horizontal"
                disabled={clearHeadersDisabled}
                className="gap-1.5"
              >
                <Checkbox
                  id="webhook-clear-headers"
                  testId="webhook-clear-headers"
                  checked={clearHeaders}
                  disabled={clearHeadersDisabled}
                  onCheckedChange={onClearHeadersChange}
                  ariaLabel={t("Clear saved auth headers")}
                />
                <FieldLabel
                  htmlFor="webhook-clear-headers"
                  className={cn(
                    "text-[11.5px] font-normal text-text-secondary",
                    clearHeadersDisabled
                      ? "cursor-not-allowed opacity-60"
                      : "cursor-pointer",
                  )}
                >
                  {t("Clear saved auth headers")}
                </FieldLabel>
              </Field>
            </div>
          ) : null}
          <div className="flex items-center gap-2 sm:col-span-2">
            <span className="text-[10.5px] text-text-tertiary">
              {t(
                "Auth headers are encrypted in the Vault and never returned to the browser.",
              )}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {editingId ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="webhook-edit-cancel"
                  disabled={busy !== null}
                  onClick={actions.onCancelEdit}
                >
                  {t("Cancel")}
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                data-testid="webhook-submit"
                disabled={busy !== null}
              >
                {submitting ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Webhook data-icon="inline-start" />
                )}
                {t(editingId ? "Save changes" : "Add webhook")}
              </Button>
            </div>
          </div>
        </FieldGroup>
      </form>

      {webhooks.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2" data-testid="webhook-list">
          {webhooks.map((webhook) => (
            <li
              key={webhook.id}
              data-testid="webhook-card"
              data-webhook-id={webhook.id}
              data-enabled={webhook.enabled ? "true" : "false"}
              className="rounded-xl border border-fill-divider bg-fill-primary p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-semibold text-text-primary">
                  {webhook.name}
                </span>
                <Badge tone={webhook.enabled ? "success" : "neutral"} size="sm">
                  {t(webhook.enabled ? "Enabled" : "Paused")}
                </Badge>
                {webhook.headerNames.length > 0 ? (
                  <span className="text-[10.5px] text-text-tertiary">
                    {t("Vault headers:")} {webhook.headerNames.join(", ")}
                  </span>
                ) : null}
                <div className="ml-auto flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="webhook-test"
                    disabled={busy !== null}
                    onClick={() => void actions.onTest(webhook)}
                  >
                    {busy === `test-${webhook.id}` ? (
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
                    onClick={() => actions.onEdit(webhook)}
                  >
                    <Pencil data-icon="inline-start" />
                    {t("Edit")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid="webhook-toggle"
                    disabled={busy !== null}
                    onClick={() => void actions.onToggle(webhook)}
                  >
                    <RefreshCw data-icon="inline-start" />
                    {t(webhook.enabled ? "Pause" : "Enable")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    data-testid="webhook-delete"
                    aria-label={t("Delete")}
                    disabled={busy !== null}
                    onClick={() => void actions.onDelete(webhook)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                {webhook.url}
              </p>
              {webhook.template ? (
                <p className="mt-1 break-all rounded-md bg-fill-secondary px-2 py-1 font-mono text-[10.5px] text-text-secondary">
                  {webhook.template}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
