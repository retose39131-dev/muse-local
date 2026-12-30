import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { DATA_RESET_CONFIRMATIONS } from "@muse/shared";
import { useDataControls } from "../../hooks/use-data-controls";
import { useMemorySettings } from "../../hooks/use-memory-settings";
import { useI18n } from "../../lib/i18n";
import { SettingRow, SettingsGroup, SettingsSubpageHeader, SettingsToggleRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";
import { DataMemoryManagerDialog, DataPrivacyCard, DataPrivacyDialog } from "./data-controls-subviews";
import { DataMemoryCard, type DataMemoryCardProps } from "./data-memory-card";
import { DataResetCard, type DataResetCardProps } from "./data-reset-card";

export { DataMemoryCard, type DataMemoryCardProps, DataResetCard, type DataResetCardProps };

type DataSubpage = "memory" | "reset" | null;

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
  const memorySettings = useMemorySettings();
  const [subpage, setSubpage] = useState<DataSubpage>(null);
  const [memoryManagerOpen, setMemoryManagerOpen] = useState(false);
  const [sandboxResetOpen, setSandboxResetOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  useEffect(() => {
    if (!openMemoryManager) return;
    setMemoryManagerOpen(true);
    onOpenMemoryManagerHandled?.();
  }, [openMemoryManager, onOpenMemoryManagerHandled]);

  const resetConfirmed = DATA_RESET_CONFIRMATIONS.some((v) => v === resetConfirmation.trim());

  return (
    <div data-testid="settings-data-panel" className="flex flex-col gap-5">
      {subpage !== null ? (
        <SettingsSubpageHeader
          title={t(subpage === "memory" ? "Import & manage memory" : "Reset Muse")}
          backLabel={t("Back")}
          backTestId="data-subpage-back"
          onBack={() => setSubpage(null)}
        />
      ) : null}

      {notice ? <AlertBanner tone={notice.kind} testId="data-controls-notice">{notice.text}</AlertBanner> : null}
      {subpage === null && memorySettings.settings && memorySettings.notice ? (
        <AlertBanner tone={memorySettings.notice.kind} testId="data-auto-extract-notice">{memorySettings.notice.text}</AlertBanner>
      ) : null}

      {subpage === null ? (
        <>
          <DataPrivacyCard onOpenLearnMore={() => setPrivacyOpen(true)} />
          <SettingsGroup
            testId="data-auto-extract-card"
            footer={t("Distill durable Memory entries locally into SQLite after completed Runs. Your data stays on your host and is never used to train cloud models.")}
          >
            <SettingsToggleRow
              id="data-auto-extract-switch"
              testId="data-auto-extract-toggle"
              label={t("Automatic memory distillation")}
              checked={memorySettings.settings?.autoExtract ?? true}
              disabled={memorySettings.loading || memorySettings.busy !== null || !memorySettings.settings}
              onCheckedChange={() => void memorySettings.handleToggleAuto()}
            />
          </SettingsGroup>
          <SettingsGroup divided>
            <div data-testid="data-memory-card">
              <SettingRow
                testId="data-memory-open"
                label={t("Import & manage memory")}
                disclosure="chevron"
                onClick={() => setSubpage("memory")}
              />
            </div>
            <div data-testid="data-export-card">
              <Button
                type="button"
                variant="ghost"
                data-testid="data-export-all"
                aria-busy={busy === "export-all"}
                disabled={busy !== null}
                onClick={() => void exportAll()}
                className="h-auto min-h-14 w-full justify-between rounded-12 px-3 py-2 text-left text-body-muse font-normal text-text-primary hover:bg-fill-secondary-elevated"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {busy === "export-all" ? <Spinner data-icon="inline-start" /> : null}
                  <span>{busy === "export-all" ? t("Exporting…") : t("Export all data")}</span>
                </span>
                <ChevronRight data-icon="inline-end" aria-hidden="true" className="text-text-tertiary" />
              </Button>
            </div>
          </SettingsGroup>
          <SettingsGroup
            testId="data-reset-card"
            footer={t("Permanently delete your Muse data, including chats, files, and ongoing tasks.")}
          >
            <SettingRow testId="data-reset-open" label={t("Reset Muse")} danger onClick={() => setSubpage("reset")} />
          </SettingsGroup>
        </>
      ) : subpage === "memory" ? (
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
      ) : (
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
      )}

      {privacyOpen ? <DataPrivacyDialog onClose={() => setPrivacyOpen(false)} /> : null}
      {memoryManagerOpen ? (
        <DataMemoryManagerDialog onClose={() => { setMemoryManagerOpen(false); void memorySettings.load(); }} />
      ) : null}
    </div>
  );
}
