import type { FormEvent } from "react";
import { Webhook } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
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

export interface WebhookFormProps {
  busy: string | null;
  form: WebhookFormModel;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onCancelEdit: () => void;
}

/** Presentational create/edit form for generic notification webhooks. */
export function WebhookForm({
  busy,
  form,
  onSubmit,
  onCancelEdit,
}: WebhookFormProps) {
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
    <form
      data-testid="webhook-form"
      data-editing={editingId ? "true" : "false"}
      aria-busy={submitting}
      onSubmit={(event) => void onSubmit(event)}
      className="mt-3"
    >
      <FieldGroup columns={2} className="gap-2.5">
        <FormField label={t("Webhook name")} htmlFor="webhook-name-input">
          <Input
            id="webhook-name-input"
            data-testid="webhook-name-input"
            value={name}
            disabled={busy !== null}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder={t("Name (e.g. Bark phone)")}
            className="h-9 rounded-12 text-footnote"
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
            className="h-9 rounded-12 font-mono text-footnote"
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
            className="font-mono text-caption-1"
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
            className="font-mono text-caption-1"
          />
        </FormField>
        {editingId && editingHeaderNames.length > 0 ? (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <p className="text-caption-1 text-text-secondary">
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
                  "text-caption-1 font-normal text-text-secondary",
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
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <span className="text-caption-2 text-text-tertiary">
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
                onClick={onCancelEdit}
              >
                {t("Cancel")}
              </Button>
            ) : null}
            <Button
              type="submit"
              size="sm"
              data-testid="webhook-submit"
              aria-busy={submitting}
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
  );
}
