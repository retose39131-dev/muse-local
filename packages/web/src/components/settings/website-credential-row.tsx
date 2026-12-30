import type { WebsiteCredentialDto } from "@muse/shared";
import { Copy, Eye, EyeOff, KeyRound, Pencil, Trash2 } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { IconButton } from "../ui/icon-button";

export interface WebsiteCredentialRowProps {
  credential: WebsiteCredentialDto;
  revealedPassword?: string;
  revealing: boolean;
  copying: boolean;
  busy: boolean;
  onEdit: (credential: WebsiteCredentialDto) => void;
  onDelete: (credential: WebsiteCredentialDto) => void;
  onToggleReveal: (credential: WebsiteCredentialDto) => void;
  onCopyPassword?: (credential: WebsiteCredentialDto) => void;
}

export function WebsiteCredentialRow({
  credential,
  revealedPassword,
  revealing,
  copying,
  busy,
  onEdit,
  onDelete,
  onToggleReveal,
  onCopyPassword,
}: WebsiteCredentialRowProps) {
  const { t } = useI18n();
  const isRevealed = revealedPassword !== undefined;

  return (
    <div
      data-testid="website-credential-row"
      data-credential-id={credential.id}
      className="flex flex-wrap items-center gap-2 rounded-12 px-3 py-2.5 transition-colors duration-150 hover:bg-fill-secondary-elevated"
    >
      <KeyRound
        aria-hidden="true"
        className="size-4 shrink-0 text-text-secondary"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-muse text-text-primary">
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
                {revealedPassword}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <IconButton
        icon={isRevealed ? EyeOff : Eye}
        label={isRevealed ? t("Hide password") : t("Reveal password")}
        testId="website-credential-reveal"
        disabled={revealing}
        aria-busy={revealing}
        onClick={() => onToggleReveal(credential)}
      />
      {onCopyPassword ? (
        <IconButton
          icon={Copy}
          label={t("Copy password")}
          testId="website-credential-copy"
          disabled={copying}
          aria-busy={copying}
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
}
