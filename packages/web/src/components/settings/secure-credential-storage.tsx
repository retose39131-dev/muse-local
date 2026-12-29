import type { FormEvent } from "react";
import type { WebsiteCredentialDto } from "@muse/shared";
import {
  ArrowLeft,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { IconButton } from "../ui/icon-button";
import { Input } from "../ui/input";
import { PasswordInput } from "../ui/password-input";
import { Spinner } from "../ui/spinner";

export interface WebsiteCredentialFormValues {
  url: string;
  name: string;
  username: string;
  password: string;
}

export interface SecureCredentialStorageProps {
  credentials: WebsiteCredentialDto[];
  loading: boolean;
  form: WebsiteCredentialFormValues;
  editingId: string | null;
  showFormPassword: boolean;
  busy: boolean;
  revealingId: string | null;
  copyingId?: string | null;
  revealed: Record<string, string>;
  notice: { kind: "ok" | "error"; text: string } | null;
  onFieldChange: (
    field: keyof WebsiteCredentialFormValues,
    value: string,
  ) => void;
  onToggleShowFormPassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
  onEdit: (credential: WebsiteCredentialDto) => void;
  onDelete: (credential: WebsiteCredentialDto) => void;
  onToggleReveal: (credential: WebsiteCredentialDto) => void;
  onCopyPassword?: (credential: WebsiteCredentialDto) => void;
}

export function SecureCredentialStorage({
  credentials,
  loading,
  form,
  editingId,
  showFormPassword,
  busy,
  revealingId,
  copyingId = null,
  revealed,
  notice,
  onFieldChange,
  onToggleShowFormPassword,
  onSubmit,
  onCancelEdit,
  onEdit,
  onDelete,
  onToggleReveal,
  onCopyPassword,
}: SecureCredentialStorageProps) {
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
    <section
      data-testid="secure-credential-storage"
      className="flex flex-col gap-4"
    >
      <div className="flex items-center gap-3">
        <IconButton
          icon={ArrowLeft}
          label={t("Back")}
          size={36}
          variant="filled"
          testId="secure-credential-back"
          onClick={onCancelEdit}
        />
        <h3 className="min-w-0 flex-1 text-title-3-emphasized text-text-primary">
          {t("Secure credential storage")}
        </h3>
        <IconButton
          icon={X}
          label={t("Close")}
          size={36}
          variant="filled"
          testId="secure-credential-close"
          onClick={onCancelEdit}
        />
      </div>

      <form
        data-testid="website-credential-form"
        data-editing={editingId ? "true" : "false"}
        aria-busy={busy}
        onSubmit={onSubmit}
        className="rounded-[28px] bg-fill-secondary p-4"
      >
        <FieldGroup className="divide-y divide-fill-divider gap-0">
          {rows.map((row) => (
            <Field
              key={row.id}
              className="flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4"
            >
              <FieldLabel
                htmlFor={`website-credential-${row.id}`}
                className="w-20 shrink-0 text-body text-text-primary"
              >
                {row.label}
              </FieldLabel>
              <Input
                id={`website-credential-${row.id}`}
                data-testid={`website-credential-${row.id}`}
                type={row.type}
                value={form[row.value]}
                disabled={busy}
                placeholder={row.placeholder}
                onChange={(event) => onFieldChange(row.value, event.target.value)}
                className="h-11 flex-1 rounded-16 bg-fill-primary px-4 text-body text-text-primary"
              />
            </Field>
          ))}
          <Field className="flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
            <FieldLabel
              htmlFor="website-credential-password"
              className="w-20 shrink-0 text-body text-text-primary"
            >
              {t("Password")}
            </FieldLabel>
            <div className="min-w-0 flex-1">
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
                className="h-11 flex-1 rounded-16 bg-fill-primary px-4 pr-11 text-body text-text-primary"
              />
            </div>
          </Field>
        </FieldGroup>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="website-credential-notice" className="mt-3">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            data-testid="website-credential-cancel"
            disabled={busy}
            onClick={onCancelEdit}
            className="h-11 rounded-full px-6"
          >
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            data-testid="website-credential-submit"
            aria-busy={busy}
            disabled={busy}
            className="h-11 rounded-full px-6"
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {editingId ? t("Save") : t("Add")}
          </Button>
        </div>
      </form>

      <section
        data-testid="website-credential-list"
        className="rounded-16 bg-fill-secondary-elevated p-2"
      >
        <div className="flex items-center gap-2 px-2 py-2">
          <ShieldCheck className="size-4 text-text-secondary" />
          <h4 className="text-body-emphasized text-text-primary">
            {t("Saved website credentials")}
          </h4>
          <span className="ml-auto text-footnote text-text-secondary">
            {t("{count} saved", { count: credentials.length })}
          </span>
        </div>
        {loading ? (
          <p className="px-2 pb-2 text-footnote text-text-secondary">
            {t("Loading…")}
          </p>
        ) : credentials.length === 0 ? (
          <p className="px-2 pb-2 text-footnote text-text-secondary">
            {t("No saved website credentials yet.")}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {credentials.map((credential) => {
              const password = revealed[credential.id];
              const isRevealed = password !== undefined;
              return (
                <div
                  key={credential.id}
                  data-testid="website-credential-row"
                  data-credential-id={credential.id}
                  className="flex flex-wrap items-center gap-2 rounded-12 bg-fill-primary px-3 py-2.5"
                >
                  <KeyRound className="size-4 shrink-0 text-text-secondary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-subheadline-medium text-text-primary">
                      {credential.name}
                    </p>
                    <p className="truncate text-footnote text-text-secondary">
                      {credential.host} · {credential.username}
                      {isRevealed ? (
                        <>
                          {" · "}
                          <span
                            data-testid="website-credential-revealed-password"
                            className="font-mono text-text-primary"
                          >
                            {password}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <IconButton
                    icon={isRevealed ? EyeOff : Eye}
                    label={
                      isRevealed ? t("Hide password") : t("Reveal password")
                    }
                    testId="website-credential-reveal"
                    disabled={revealingId === credential.id}
                    onClick={() => onToggleReveal(credential)}
                  />
                  {onCopyPassword ? (
                    <IconButton
                      icon={Copy}
                      label={t("Copy password")}
                      testId="website-credential-copy"
                      disabled={copyingId === credential.id}
                      aria-busy={copyingId === credential.id}
                      onClick={() => onCopyPassword(credential)}
                    />
                  ) : null}
                  <IconButton
                    icon={Pencil}
                    label={t("Edit")}
                    testId="website-credential-edit"
                    disabled={busy}
                    onClick={() => onEdit(credential)}
                  />
                  <IconButton
                    icon={Trash2}
                    label={t("Delete")}
                    testId="website-credential-delete"
                    disabled={busy}
                    onClick={() => onDelete(credential)}
                    className="hover:text-text-destructive"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </section>
  );
}
