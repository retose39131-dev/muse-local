import { useI18n } from "../../lib/i18n";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";

export interface ShellDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
  version: string | null;
  sandboxStatus: string | null;
  ownerId: number;
}

export function ShellDiagnosticsModal({
  open,
  onClose,
  version,
  sandboxStatus,
  ownerId,
}: ShellDiagnosticsModalProps) {
  const { t } = useI18n();
  if (!open) return null;
  return (
    <ModalDialog
      title={t("Diagnostics")}
      onClose={onClose}
      testId="diagnostics-modal"
      panelClassName="max-w-md p-5"
    >
      <DialogHeader
        title={t("Diagnostics")}
        closeLabel={t("Close")}
        closeTestId="diagnostics-close"
        onClose={onClose}
      />
      <dl className="mt-4 flex flex-col gap-2 text-[12.5px]">
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">{t("Control Plane version")}</dt>
          <dd className="font-mono text-text-primary">{version ?? "—"}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">{t("Vault")}</dt>
          <dd className="text-text-success">{t("Unlocked")}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">{t("Sandbox")}</dt>
          <dd className="text-text-primary">{sandboxStatus ?? "—"}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-text-secondary">{t("Owner")}</dt>
          <dd className="font-mono text-text-primary">#{ownerId}</dd>
        </div>
      </dl>
    </ModalDialog>
  );
}
