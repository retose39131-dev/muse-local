import { ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { MemoryView } from "../views/memory-view";

export function DataPrivacyCard({
  onOpenLearnMore,
}: {
  onOpenLearnMore: () => void;
}) {
  const { t } = useI18n();
  return (
    <section
      data-testid="data-privacy-card"
      className="flex items-start gap-3.5 rounded-16 bg-fill-secondary-elevated p-4"
    >
      <ShieldCheck
        aria-hidden="true"
        className="mt-0.5 size-5 shrink-0 text-text-primary"
      />
      <div className="min-w-0 flex-1">
        <h3 className="text-body-emphasized text-text-primary">
          {t("We value your privacy")}
        </h3>
        <p className="mt-0.5 text-subheadline text-text-secondary">
          {t(
            "How Control Plane, Sandbox, Sentinel and the Vault isolate your data and secrets.",
          )}
          <button
            type="button"
            data-testid="data-privacy-learn-more"
            onClick={onOpenLearnMore}
            className="ml-1 text-accent hover:underline"
          >
            {t("Learn more")}
          </button>
        </p>
      </div>
    </section>
  );
}

export function DataPrivacyDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <ModalDialog
      title={t("We value your privacy")}
      size="md"
      onClose={onClose}
      testId="data-privacy-dialog"
      panelClassName="max-h-[min(620px,90vh)] overflow-y-auto p-6"
    >
      <DialogHeader
        title={t("We value your privacy")}
        closeLabel={t("Close")}
        closeTestId="data-privacy-dialog-close"
        onClose={onClose}
      />
      <div
        data-testid="data-privacy-detail"
        className="mt-3 flex flex-col gap-3 text-subheadline leading-6 text-text-secondary"
      >
        <p>
          {t(
            "Muse Local is fully self-hosted on your own machine. Chats, Memory, Goals, ideas, Feed, routines and Artifacts live in a local SQLite database, while provider keys, OAuth tokens and website credentials are encrypted in the Vault outside the Sandbox. Nothing is sent to Meta or used to train models.",
          )}
        </p>
        <p>
          {t(
            "No telemetry is collected by the Control Plane. Secrets live in the encrypted Vault and full data exports deliberately exclude passwords and tokens.",
          )}
        </p>
      </div>
    </ModalDialog>
  );
}

export function DataMemoryManagerDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <ModalDialog
      title={t("Memory")}
      size="xl"
      onClose={onClose}
      testId="memory-manager-dialog"
      panelClassName="flex max-h-[min(720px,92vh)] flex-col overflow-hidden p-0"
    >
      <DialogHeader
        title={t("Manage memory")}
        closeLabel={t("Close")}
        closeTestId="memory-manager-close"
        onClose={onClose}
        className="shrink-0 px-5 pb-2 pt-4"
      />
      <div className="muse-scrollbar flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pb-6 pt-2">
        <MemoryView embedded />
        <MemorySettingsPanel embedded />
      </div>
    </ModalDialog>
  );
}
