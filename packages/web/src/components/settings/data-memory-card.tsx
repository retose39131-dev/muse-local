import type { ChangeEvent, FormEvent } from "react";
import { Download, FileJson, Upload } from "lucide-react";
import type { DataControlsBusyKind } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { Button } from "../ui/button";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export interface DataMemoryCardProps {
  busy: DataControlsBusyKind;
  importOpen: boolean;
  importText: string;
  onOpenMemoryManager: () => void;
  onExportMemory: () => void;
  onToggleImportOpen: () => void;
  onImportTextChange: (value: string) => void;
  onSubmitImport: (event: FormEvent<HTMLFormElement>) => void;
  onImportFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onCancelImport: () => void;
}

export function DataMemoryCard({
  busy,
  importOpen,
  importText,
  onOpenMemoryManager,
  onExportMemory,
  onToggleImportOpen,
  onImportTextChange,
  onSubmitImport,
  onImportFile,
  onCancelImport,
}: DataMemoryCardProps) {
  const { t } = useI18n();
  return (
    <SettingsGroup divided testId="data-memory-card">
      <div className="flex flex-col">
        <SettingRow
          testId="data-memory-import-open"
          label={t("Import memory")}
          disclosure="chevron"
          disabled={busy !== null}
          onClick={onToggleImportOpen}
        />
        {importOpen ? (
          <form
            data-testid="data-memory-import-form"
            onSubmit={onSubmitImport}
            className="mx-2 mb-2 mt-1 flex flex-col gap-2.5 rounded-12 bg-fill-primary p-3"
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
                  onChange={(event) => onImportTextChange(event.target.value)}
                  rows={4}
                  placeholder={t(
                    "# Preference\n- Owner prefers concise Chinese answers.",
                  )}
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
                    onChange={onImportFile}
                    className="sr-only"
                  />
                </label>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={onCancelImport}
              >
                {t("Cancel")}
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <SettingRow
        testId="memory-manage-open"
        label={t("Manage memory")}
        disclosure="chevron"
        onClick={onOpenMemoryManager}
      />

      <SettingRow
        label={t("Export memory")}
        control={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="data-memory-export"
            aria-busy={busy === "memory-export"}
            disabled={busy !== null}
            onClick={onExportMemory}
          >
            {busy === "memory-export" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Download data-icon="inline-start" />
            )}
            {busy === "memory-export" ? t("Exporting…") : t("Export memory")}
          </Button>
        }
      />
    </SettingsGroup>
  );
}
