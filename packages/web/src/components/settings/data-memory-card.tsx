import type { ChangeEvent, FormEvent } from "react";
import { Brain, Download, FileJson, Upload } from "lucide-react";
import type { DataControlsBusyKind } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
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
            onClick={onOpenMemoryManager}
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
              onClick={onExportMemory}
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
              onClick={onToggleImportOpen}
            >
              <Upload data-icon="inline-start" />
              {t("Import memory")}
            </Button>
          </div>
          {importOpen ? (
            <form
              data-testid="data-memory-import-form"
              onSubmit={onSubmitImport}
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
                    onChange={(event) => onImportTextChange(event.target.value)}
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
      </SectionCard>
    </div>
  );
}
