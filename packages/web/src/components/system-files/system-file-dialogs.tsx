import { Download, Eye, Plus, Trash2 } from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import type { DeleteSystemFileTarget } from "../../hooks/use-system-files";
import { useI18n, type Translate } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import type { FloatingMenuItem } from "../ui/floating-menu";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";
import { Spinner } from "../ui/spinner";

export type DeleteTarget = DeleteSystemFileTarget;

export function buildSystemFileMenuItems(
  entry: SystemFileEntryDto | null | undefined,
  t: Translate,
): FloatingMenuItem[] {
  if (!entry) return [];
  const isDirectory = entry.kind === "directory";
  return [
    {
      id: "open",
      label: isDirectory ? t("Open") : t("Preview"),
      icon: Eye,
      testId: "system-file-menu-open",
    },
    {
      id: "download",
      label: t("Download"),
      icon: Download,
      disabled: isDirectory,
      testId: "system-file-menu-download",
    },
    {
      id: "delete",
      label: t("Delete"),
      icon: Trash2,
      danger: true,
      disabled: entry.isCore || isDirectory,
      testId: "system-file-menu-delete",
    },
  ];
}

export interface SystemFileCreateDialogProps {
  open: boolean;
  fileName: string;
  busy: boolean;
  error: string | null;
  onFileNameChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}

export function SystemFileCreateDialog({
  open,
  fileName,
  busy,
  error,
  onFileNameChange,
  onClose,
  onSubmit,
}: SystemFileCreateDialogProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <ModalDialog
      title={t("New file")}
      size="sm"
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      testId="system-file-create-dialog"
      panelClassName="p-5"
    >
      <p className="text-body-emphasized text-text-primary">{t("New file")}</p>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="system-file-create-name">
              {t("File name")}
            </FieldLabel>
            <Input
              id="system-file-create-name"
              data-testid="system-file-create-name"
              value={fileName}
              autoFocus
              onChange={(event) => onFileNameChange(event.target.value)}
              placeholder={t("e.g. notes.md")}
            />
          </Field>
        </FieldGroup>
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <div className="mt-1 flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            data-testid="system-file-create-cancel"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            data-testid="system-file-create-submit"
            aria-busy={busy}
            disabled={!fileName.trim() || busy}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Plus data-icon="inline-start" />
            )}
            {t("Create")}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

export interface SystemFileDeleteDialogProps {
  target: DeleteTarget | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function SystemFileDeleteDialog({
  target,
  busy,
  onClose,
  onConfirm,
}: SystemFileDeleteDialogProps) {
  const { t } = useI18n();
  if (!target) return null;

  return (
    <ModalDialog
      title={t("Delete file?")}
      size="sm"
      onClose={() => {
        if (busy) return;
        onClose();
      }}
      testId="system-file-delete-dialog"
      panelClassName="p-5"
    >
      <p className="text-body-emphasized text-text-primary">
        {t("Delete file?")}
      </p>
      <p className="mt-2 text-subheadline text-text-secondary">
        {t("This permanently deletes {name}. This action cannot be undone.", {
          name: target.name,
        })}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid="system-file-delete-cancel"
          disabled={busy}
          onClick={onClose}
        >
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          variant="danger"
          data-testid="system-file-delete-confirm"
          aria-busy={busy}
          disabled={busy || target.isCore}
          onClick={onConfirm}
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Trash2 data-icon="inline-start" />
          )}
          {t("Delete")}
        </Button>
      </div>
    </ModalDialog>
  );
}
