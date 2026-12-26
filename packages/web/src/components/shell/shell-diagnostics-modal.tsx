import { CircleHelp, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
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
      overlayClassName="z-[70] bg-black/25 p-4 backdrop-blur-[2px] sm:p-4"
      panelClassName="max-w-md rounded-2xl border-fill-divider p-5 shadow-2xl"
    >
      <div className="flex items-center gap-2">
        <CircleHelp className="size-4 text-accent" />
        <h2 className="text-[15px] font-semibold text-text-primary">{t("Diagnostics")}</h2>
        <button
          type="button"
          aria-label={t("Close")}
          onClick={onClose}
          className="ml-auto inline-flex size-8 items-center justify-center rounded-full bg-fill-secondary text-text-secondary"
        >
          <X className="size-4" />
        </button>
      </div>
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
