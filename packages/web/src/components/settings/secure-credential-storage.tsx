import { useRef, type FormEvent } from "react";
import type { WebsiteCredentialDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import {
  WebsiteCredentialForm,
  type WebsiteCredentialFormValues,
} from "./website-credential-form";
import { WebsiteCredentialRow } from "./website-credential-row";

export type { WebsiteCredentialFormValues } from "./website-credential-form";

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
  view?: "all" | "list" | "form";
  onOpenForm?: () => void;
  onFieldChange: (field: keyof WebsiteCredentialFormValues, value: string) => void;
  onToggleShowFormPassword: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
  onEdit: (credential: WebsiteCredentialDto) => void;
  onDelete: (credential: WebsiteCredentialDto) => void;
  onToggleReveal: (credential: WebsiteCredentialDto) => void;
  onCopyPassword?: (credential: WebsiteCredentialDto) => void;
}

export function SecureCredentialStorage({
  credentials, loading, form, editingId, showFormPassword, busy,
  revealingId, copyingId = null, revealed, notice,
  view = "all", onOpenForm,
  onFieldChange, onToggleShowFormPassword, onSubmit, onCancelEdit,
  onEdit, onDelete, onToggleReveal, onCopyPassword,
}: SecureCredentialStorageProps) {
  const { t } = useI18n();
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddClick = () => {
    if (onOpenForm) {
      onOpenForm();
      return;
    }
    if (editingId) onCancelEdit();
    urlInputRef.current?.focus();
  };

  return (
    <section data-testid="secure-credential-storage" className="flex flex-col gap-5">
      {view !== "form" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-subheadline text-text-primary">
            {t("Securely store passwords for your agent to use.")}
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="secure-credential-add"
            disabled={busy}
            onClick={handleAddClick}
          >
            {t("Add")}
          </Button>
        </div>
      ) : null}

      {view === "list" && notice ? (
        <AlertBanner tone={notice.kind} testId="website-credential-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      {view !== "list" ? (
        <WebsiteCredentialForm
          urlInputRef={urlInputRef}
          form={form}
          editingId={editingId}
          showFormPassword={showFormPassword}
          busy={busy}
          notice={notice}
          onFieldChange={onFieldChange}
          onToggleShowFormPassword={onToggleShowFormPassword}
          onSubmit={onSubmit}
          onCancelEdit={onCancelEdit}
        />
      ) : null}

      {view !== "form" ? (
        <SettingsGroup
          testId="website-credential-list"
          label={t("Saved website credentials")}
          action={
            <span className="text-footnote text-text-secondary">
              {t("{count} saved", { count: credentials.length })}
            </span>
          }
          divided
        >
          {loading ? (
            <p className="px-3 py-2.5 text-footnote text-text-secondary">{t("Loading…")}</p>
          ) : credentials.length === 0 ? (
            <p className="px-3 py-2.5 text-footnote text-text-secondary">
              {t("No saved website credentials yet.")}
            </p>
          ) : (
            credentials.map((credential) => (
              <WebsiteCredentialRow
                key={credential.id}
                credential={credential}
                revealedPassword={revealed[credential.id]}
                revealing={revealingId === credential.id}
                copying={copyingId === credential.id}
                busy={busy}
                onEdit={onEdit}
                onDelete={onDelete}
                onToggleReveal={onToggleReveal}
                onCopyPassword={onCopyPassword}
              />
            ))
          )}
        </SettingsGroup>
      ) : null}
    </section>
  );
}
