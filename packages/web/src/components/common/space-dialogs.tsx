import { useEffect, useState } from "react";
import type { SpaceIconId } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";
import { SpaceIconPicker, inferSpaceIconId } from "./space-icon";

export function RenameSpaceDialog({
  open,
  initialTitle,
  heading,
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  initialTitle: string;
  heading?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (nextTitle: string) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(initialTitle);
  const dialogHeading = heading ?? t("Rename space");

  useEffect(() => {
    if (open) setTitle(initialTitle);
  }, [initialTitle, open]);

  if (!open) return null;

  const submit = () => {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    onConfirm(trimmed);
  };

  return (
    <ModalDialog
      title={dialogHeading}
      size="sm"
      onClose={onClose}
      testId="rename-space-dialog"
      panelClassName="p-6"
    >
      <div className="flex flex-col gap-4">
        <DialogHeader
          title={dialogHeading}
          onClose={onClose}
          closeLabel={t("Close")}
          closeTestId="rename-space-close"
        />
        <FormField label={t("Title")} htmlFor="rename-space-input">
          <Input
            id="rename-space-input"
            data-testid="rename-space-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submit();
              }
            }}
            autoFocus
            maxLength={200}
          />
        </FormField>
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            data-testid="rename-space-submit"
            disabled={!title.trim() || busy}
            onClick={submit}
          >
            {t("Save")}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

export function ChangeSpaceIconDialog({
  open,
  title,
  initialIcon,
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  initialIcon?: SpaceIconId | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (nextIcon: SpaceIconId) => void;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<SpaceIconId>(() =>
    inferSpaceIconId(title, initialIcon),
  );

  useEffect(() => {
    if (open) setSelected(inferSpaceIconId(title, initialIcon));
  }, [initialIcon, open, title]);

  if (!open) return null;

  return (
    <ModalDialog
      title={t("Change icon")}
      size="sm"
      onClose={onClose}
      testId="change-space-icon-dialog"
      panelClassName="p-6"
    >
      <div className="flex flex-col gap-4">
        <DialogHeader
          title={t("Change icon")}
          onClose={onClose}
          closeLabel={t("Close")}
          closeTestId="change-space-icon-close"
        />
        <SpaceIconPicker value={selected} onSelect={setSelected} />
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            data-testid="change-space-icon-submit"
            disabled={busy}
            onClick={() => onConfirm(selected)}
          >
            {t("Save")}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
