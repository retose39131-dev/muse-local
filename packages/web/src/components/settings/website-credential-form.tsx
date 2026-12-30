import type { FormEvent, RefObject } from "react";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { PasswordInput } from "../ui/password-input";
import { Spinner } from "../ui/spinner";

export interface WebsiteCredentialFormValues {
  url: string;
  name: string;
  username: string;
  password: string;
}

export interface WebsiteCredentialFormProps {
  urlInputRef?: RefObject<HTMLInputElement | null>;
  form: WebsiteCredentialFormValues;
  editingId: string | null;
  showFormPassword: boolean;
  busy: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onFieldChange: (
    field: keyof WebsiteCredentialFormValues,
    value: string,
  ) => void;
  onToggleShowFormPassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
}

export function WebsiteCredentialForm({
  urlInputRef,
  form,
  editingId,
  showFormPassword,
  busy,
  notice,
  onFieldChange,
  onToggleShowFormPassword,
  onSubmit,
  onCancelEdit,
}: WebsiteCredentialFormProps) {
  const { t } = useI18n();
  const rows: Array<{
    id: string;
    label: string;
    value: keyof WebsiteCredentialFormValues;
    placeholder: string;
    type?: "url" | "text";
  }> = [
    {
      id: "url",
      label: t("URL"),
      value: "url",
      placeholder: t("https://example.com"),
      type: "url",
    },
    {
      id: "name",
      label: t("Name"),
      value: "name",
      placeholder: t("Login name"),
      type: "text",
    },
    {
      id: "username",
      label: t("Username"),
      value: "username",
      placeholder: t("Username or email"),
      type: "text",
    },
  ];

  return (
    <form
      data-testid="website-credential-form"
      data-editing={editingId ? "true" : "false"}
      aria-busy={busy}
      onSubmit={onSubmit}
      className="rounded-16 bg-fill-secondary-elevated p-4"
    >
      <FieldGroup className="gap-0 divide-y divide-fill-divider">
        {rows.map((row) => (
          <Field
            key={row.id}
            className="flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4"
          >
            <FieldLabel
              htmlFor={`website-credential-${row.id}`}
              className="w-20 shrink-0 text-body-muse font-normal text-text-primary"
            >
              {row.label}
            </FieldLabel>
            <Input
              ref={row.id === "url" ? urlInputRef : undefined}
              id={`website-credential-${row.id}`}
              data-testid={`website-credential-${row.id}`}
              type={row.type}
              value={form[row.value]}
              disabled={busy}
              placeholder={row.placeholder}
              onChange={(event) => onFieldChange(row.value, event.target.value)}
              className="h-10 flex-1 rounded-12 bg-fill-primary px-3 text-body-muse text-text-primary"
            />
          </Field>
        ))}
        <Field className="flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4">
          <FieldLabel
            htmlFor="website-credential-password"
            className="w-20 shrink-0 text-body-muse font-normal text-text-primary"
          >
            {t("Password")}
          </FieldLabel>
          <div className="min-w-0 flex-1 [&_[data-slot=input-group]]:bg-fill-primary">
            <PasswordInput
              id="website-credential-password"
              data-testid="website-credential-password"
              toggleTestId="website-credential-password-toggle"
              value={form.password}
              disabled={busy}
              show={showFormPassword}
              onToggleShow={onToggleShowFormPassword}
              showLabel={t("Show password")}
              hideLabel={t("Hide password")}
              placeholder={
                editingId
                  ? t("Leave blank to keep the saved password")
                  : t("Password")
              }
              onChange={(value) => onFieldChange("password", value)}
              className="h-10 flex-1 text-body-muse text-text-primary"
            />
          </div>
        </Field>
      </FieldGroup>

      {notice ? (
        <AlertBanner
          tone={notice.kind}
          testId="website-credential-notice"
          className="mt-3"
        >
          {notice.text}
        </AlertBanner>
      ) : null}

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid="website-credential-cancel"
          disabled={busy}
          onClick={onCancelEdit}
        >
          {t("Cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          data-testid="website-credential-submit"
          aria-busy={busy}
          disabled={busy}
        >
          {busy ? <Spinner data-icon="inline-start" /> : null}
          {editingId ? t("Save") : t("Add")}
        </Button>
      </div>
    </form>
  );
}
