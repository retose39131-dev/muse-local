import { useEffect, useState } from "react";
import { Download, ShieldCheck } from "lucide-react";
import { DATA_RESET_CONFIRMATIONS } from "@muse/shared";
import { useDataControls } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { Spinner } from "../ui/spinner";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { MemoryView } from "../views/memory-view";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";
import { DataMemoryCard, type DataMemoryCardProps } from "./data-memory-card";
import { DataResetCard, type DataResetCardProps } from "./data-reset-card";

export { DataMemoryCard, type DataMemoryCardProps, DataResetCard, type DataResetCardProps };

export function DataControlsPanel({
  openMemoryManager = false,
  onOpenMemoryManagerHandled,
}: {
  openMemoryManager?: boolean;
  onOpenMemoryManagerHandled?: () => void;
} = {}) {
  const { t } = useI18n();
  const {
    busy, notice, resetConfirmation, setResetConfirmation, importOpen, setImportOpen,
    importText, setImportText, exportAll, resetMuse, exportMemory, submitImport, importFile,
  } = useDataControls();
  const [memoryManagerOpen, setMemoryManagerOpen] = useState(false);
  const [sandboxResetOpen, setSandboxResetOpen] = useState(false);
  const [privacyExpanded, setPrivacyExpanded] = useState(false);

  useEffect(() => {
    if (!openMemoryManager) return;
    setMemoryManagerOpen(true);
    onOpenMemoryManagerHandled?.();
  }, [openMemoryManager, onOpenMemoryManagerHandled]);
  const resetConfirmed = DATA_RESET_CONFIRMATIONS.some((v) => v === resetConfirmation.trim());

  return (
    <div data-testid="settings-data-panel" className="flex flex-col gap-5">
      {notice ? (
        <AlertBanner tone={notice.kind} testId="data-controls-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      <section
        data-testid="data-privacy-card"
        className="flex items-start gap-3.5 rounded-16 bg-fill-secondary-elevated p-4"
      >
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-text-primary" />
        <div className="min-w-0 flex-1">
          <h3 className="text-body-emphasized text-text-primary">
            {t("We value your privacy")}
          </h3>
          <p className="mt-0.5 text-subheadline text-text-secondary">
            {t("How Control Plane, Sandbox, Sentinel and the Vault isolate your data and secrets.")}
          </p>
          <button
            type="button"
            data-testid="data-privacy-learn-more"
            aria-expanded={privacyExpanded}
            onClick={() => setPrivacyExpanded((value) => !value)}
            className="mt-1 text-subheadline text-accent hover:underline"
          >
            {t(privacyExpanded ? "Show less" : "Learn more")}
          </button>
          {privacyExpanded ? (
            <p data-testid="data-privacy-detail" className="mt-2 text-footnote text-text-secondary">
              {t("Muse Local is fully self-hosted on your own machine. Chats, Memory, Goals, ideas, Feed, routines and Artifacts live in a local SQLite database, while provider keys, OAuth tokens and website credentials are encrypted in the Vault outside the Sandbox. Nothing is sent to Meta or used to train models.")}
            </p>
          ) : null}
        </div>
      </section>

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

      <SettingsGroup testId="data-export-card">
        <SettingRow
          label={t("Export all data")}
          description={t("Includes every Thread, message, Memory entry, Goal, idea, Feed post, Routine, Artifact metadata and System File.")}
          control={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="data-export-all"
              aria-busy={busy === "export-all"}
              disabled={busy !== null}
              onClick={() => void exportAll()}
            >
              {busy === "export-all" ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
              {busy === "export-all" ? t("Exporting…") : t("Export all data")}
            </Button>
          }
        />
      </SettingsGroup>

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
          <div className="muse-scrollbar flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pb-6 pt-2">
            <MemoryView embedded />
            <MemorySettingsPanel embedded />
          </div>
        </ModalDialog>
      ) : null}
    </div>
  );
}
