import { useEffect, useState } from "react";
import { Database, Download, ShieldCheck } from "lucide-react";
import { DATA_RESET_CONFIRMATIONS } from "@muse/shared";
import { useDataControls } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { Spinner } from "../ui/spinner";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { MemoryView } from "../views/memory-view";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";
import { DataMemoryCard, type DataMemoryCardProps } from "./data-memory-card";
import { DataResetCard, type DataResetCardProps } from "./data-reset-card";

export {
  DataMemoryCard,
  type DataMemoryCardProps,
  DataResetCard,
  type DataResetCardProps,
};

export function DataControlsPanel({
  openMemoryManager = false,
  onOpenMemoryManagerHandled,
}: {
  openMemoryManager?: boolean;
  onOpenMemoryManagerHandled?: () => void;
} = {}) {
  const { t } = useI18n();
  const {
    busy,
    notice,
    resetConfirmation,
    setResetConfirmation,
    importOpen,
    setImportOpen,
    importText,
    setImportText,
    exportAll,
    resetMuse,
    exportMemory,
    submitImport,
    importFile,
  } = useDataControls();
  const [memoryManagerOpen, setMemoryManagerOpen] = useState(false);
  const [sandboxResetOpen, setSandboxResetOpen] = useState(false);

  useEffect(() => {
    if (!openMemoryManager) return;
    setMemoryManagerOpen(true);
    onOpenMemoryManagerHandled?.();
  }, [openMemoryManager, onOpenMemoryManagerHandled]);
  const resetConfirmed = DATA_RESET_CONFIRMATIONS.some(
    (value) => value === resetConfirmation.trim(),
  );

  return (
    <div data-testid="settings-data-panel" className="flex flex-col gap-5">
      {notice ? (
        <AlertBanner tone={notice.kind} testId="data-controls-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      <div data-testid="data-privacy-card">
        <SectionCard
          title={t("Your privacy")}
          description={t("We value your privacy")}
          icon={<ShieldCheck className="size-[18px]" />}
          action={
            <Badge tone="success" framed>
              {t("Local SQLite + Vault")}
            </Badge>
          }
        >
          <div className="px-2.5 pb-2.5">
            <p className="text-subheadline leading-5 text-text-secondary">
              {t(
                "Muse Local is fully self-hosted on your own machine. Chats, Memory, Goals, ideas, Feed, routines and Artifacts live in a local SQLite database, while provider keys, OAuth tokens and website credentials are encrypted in the Vault outside the Sandbox. Nothing is sent to Meta or used to train models.",
              )}
            </p>
          </div>
        </SectionCard>
      </div>

      <DataMemoryCard
        busy={busy}
        importOpen={importOpen}
        importText={importText}
        onOpenMemoryManager={() => setMemoryManagerOpen(true)}
        onExportMemory={() => void exportMemory()}
        onToggleImportOpen={() => setImportOpen(!importOpen)}
        onImportTextChange={setImportText}
        onSubmitImport={(event) => void submitImport(event)}
        onImportFile={(event) => void importFile(event)}
        onCancelImport={() => setImportOpen(false)}
      />

      <div data-testid="data-export-card">
        <SectionCard
          title={t("Export all data")}
          description={t(
            "Download a portable JSON bundle of Threads, messages, Memory, Goals, ideas, Feed, routines, Artifacts, System Files and non-secret settings. Vault secrets and passwords are never exported.",
          )}
          icon={<Database className="size-[18px]" />}
          action={
            <Button
              type="button"
              size="sm"
              data-testid="data-export-all"
              aria-busy={busy === "export-all"}
              disabled={busy !== null}
              onClick={() => void exportAll()}
            >
              {busy === "export-all" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Download data-icon="inline-start" />
              )}
              {busy === "export-all" ? t("Exporting…") : t("Export all data")}
            </Button>
          }
        >
          <div className="px-2.5 pb-2.5 text-footnote text-text-secondary">
            {t(
              "Includes every Thread, message, Memory entry, Goal, idea, Feed post, Routine, Artifact metadata and System File.",
            )}
          </div>
        </SectionCard>
      </div>

      <DataResetCard
        busy={busy}
        resetConfirmation={resetConfirmation}
        resetConfirmed={resetConfirmed}
        sandboxResetOpen={sandboxResetOpen}
        sandboxResetContent={sandboxResetOpen ? <SandboxResetPanel /> : null}
        onResetConfirmationChange={setResetConfirmation}
        onResetMuse={() => void resetMuse()}
        onToggleSandboxReset={() => setSandboxResetOpen((value) => !value)}
      />

      {memoryManagerOpen ? (
        <ModalDialog
          title={t("Memory")}
          size="xl"
          onClose={() => setMemoryManagerOpen(false)}
          testId="memory-manager-dialog"
          panelClassName="flex max-h-[min(720px,92vh)] flex-col overflow-hidden p-0"
        >
          <DialogHeader
            title={t("Manage memory")}
            closeLabel={t("Close")}
            closeTestId="memory-manager-close"
            onClose={() => setMemoryManagerOpen(false)}
            className="shrink-0 px-5 pb-2 pt-4"
          />
          <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
            <MemoryView />
            <MemorySettingsPanel />
          </div>
        </ModalDialog>
      ) : null}
    </div>
  );
}
