import type { FormEvent } from "react";
import type { WebsiteCredentialDto } from "@muse/shared";
import { ArrowLeft, ShieldCheck, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { IconButton } from "../ui/icon-button";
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

      <WebsiteCredentialForm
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

      <section
        data-testid="website-credential-list"
        className="rounded-16 bg-fill-secondary-elevated p-2"
      >
        <div className="flex items-center gap-2 px-2 py-2">
          <ShieldCheck
            aria-hidden="true"
            className="size-4 text-text-secondary"
          />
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
            {credentials.map((credential) => (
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
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
