import { useEffect, useState } from "react";
import {
  Brain,
  Database,
  Download,
  FileJson,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { DATA_RESET_CONFIRMATIONS } from "@muse/shared";
import { useDataControls } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { DialogHeader } from "../ui/dialog-header";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";
import { SectionCard } from "../ui/card";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { MemorySettingsPanel } from "../views/memory-settings-panel";
import { MemoryView } from "../views/memory-view";
import { SandboxResetPanel } from "../views/sandbox-reset-panel";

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

      <div data-testid="data-memory-card">
        <SectionCard
          title={t("Import and export Memory")}
          description={t("Move your personal Memory between Muse Local instances with Markdown.")}
          icon={<Brain className="size-[18px]" />}
          action={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="memory-manage-open"
              onClick={() => setMemoryManagerOpen(true)}
            >
              {t("Manage memory")}
            </Button>
          }
        >
          <div className="flex flex-col gap-3 px-2.5 pb-2.5">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="data-memory-export"
                aria-busy={busy === "memory-export"}
                disabled={busy !== null}
                onClick={() => void exportMemory()}
              >
                {busy === "memory-export" ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                {busy === "memory-export" ? t("Exporting…") : t("Export memory")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="data-memory-import-open"
                aria-expanded={importOpen}
                disabled={busy !== null}
                onClick={() => setImportOpen(!importOpen)}
              >
                <Upload data-icon="inline-start" />
                {t("Import memory")}
              </Button>
            </div>
            {importOpen ? (
              <form
                data-testid="data-memory-import-form"
                onSubmit={(event) => void submitImport(event)}
                className="flex flex-col gap-2 rounded-12 bg-fill-primary p-3"
              >
                <FieldGroup className="gap-2">
                  <Field disabled={busy !== null}>
                    <FieldLabel htmlFor="data-memory-import-text" className="sr-only">
                      {t("Import memory")}
                    </FieldLabel>
                    <Textarea
                      id="data-memory-import-text"
                      data-testid="data-memory-import-text"
                      aria-label={t("Import memory")}
                      value={importText}
                      disabled={busy !== null}
                      onChange={(event) => setImportText(event.target.value)}
                      rows={4}
                      placeholder={t("# Preference\n- Owner prefers concise Chinese answers.")}
                    />
                  </Field>
                </FieldGroup>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    data-testid="data-memory-import-submit"
                    aria-busy={busy === "memory-import"}
                    disabled={busy !== null || !importText.trim()}
                  >
                    {busy === "memory-import" ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <Upload data-icon="inline-start" />
                    )}
                    {busy === "memory-import" ? t("Importing…") : t("Import")}
                  </Button>
                  <Button asChild variant="secondary" size="sm">
                    <label
                      className={cn(
                        "cursor-pointer",
                        busy !== null && "pointer-events-none opacity-45",
                      )}
                    >
                      <FileJson data-icon="inline-start" />
                      {t("Choose file")}
                      <input
                        type="file"
                        accept=".md,.markdown,.txt"
                        data-testid="data-memory-import-file"
                        disabled={busy !== null}
                        onChange={(event) => void importFile(event)}
                        className="sr-only"
                      />
                    </label>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => setImportOpen(false)}
                  >
                    {t("Cancel")}
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </SectionCard>
      </div>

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

      <div data-testid="data-reset-card">
        <SectionCard
          title={t("Reset Muse")}
          description={t(
            "Permanently wipe Owner Threads, messages, Memory, Goals, ideas, Feed, routines, Artifacts and System Files, then reset the Sandbox workspace. Owner login, the Vault master key, provider keys, Connector/MCP config, policies and notification settings are preserved.",
          )}
          icon={<RotateCcw className="size-[18px]" />}
          action={
            <Badge tone="danger" framed>
              {t("Danger zone")}
            </Badge>
          }
        >
          <FieldGroup className="gap-3 px-2.5 pb-2.5">
            <Field disabled={busy !== null}>
              <FieldLabel htmlFor="data-reset-confirmation" className="sr-only">
                {t("Type RESET to confirm")}
              </FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="data-reset-confirmation"
                  data-testid="data-reset-confirmation"
                  aria-label={t("Type RESET to confirm")}
                  value={resetConfirmation}
                  disabled={busy !== null}
                  onChange={(event) => setResetConfirmation(event.target.value)}
                  placeholder={t("Type RESET")}
                  className="h-9 max-w-[220px]"
                />
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  data-testid="data-reset-submit"
                  aria-busy={busy === "reset"}
                  disabled={busy !== null || !resetConfirmed}
                  onClick={() => void resetMuse()}
                >
                  {busy === "reset" ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Trash2 data-icon="inline-start" />
                  )}
                  {busy === "reset" ? t("Resetting…") : t("Reset Muse")}
                </Button>
                <span className="text-footnote text-text-tertiary">
                  {t("This action cannot be undone.")}
                </span>
              </div>
            </Field>
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="sandbox-reset-toggle"
                aria-expanded={sandboxResetOpen}
                onClick={() => setSandboxResetOpen((value) => !value)}
              >
                {t("Sandbox workspace reset only")}
              </Button>
            </div>
            {sandboxResetOpen ? <SandboxResetPanel /> : null}
          </FieldGroup>
        </SectionCard>
      </div>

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
