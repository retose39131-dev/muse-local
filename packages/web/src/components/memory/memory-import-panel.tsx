import type { RefObject } from "react";
import { Upload, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Textarea } from "../ui/textarea";

export interface MemoryImportPanelProps {
  importText: string;
  busy: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onImportTextChange: (value: string) => void;
  onImport: (markdown: string) => void | Promise<void>;
  onImportFile: (file: File | null) => void | Promise<void>;
  onClose: () => void;
}

/** Presentational Markdown Memory import panel. */
export function MemoryImportPanel({
  importText,
  busy,
  fileInputRef,
  onImportTextChange,
  onImport,
  onImportFile,
  onClose,
}: MemoryImportPanelProps) {
  const { t } = useI18n();
  return (
    <Card asChild variant="grouped" className="p-4">
      <section data-testid="memory-import-panel">
        <div className="flex items-center gap-2">
          <Upload aria-hidden="true" className="size-3.5 text-text-tertiary" />
          <h2 className="text-subheadline-emphasized text-text-primary">
            {t("Import Markdown")}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("Close import panel")}
            onClick={onClose}
            className="ml-auto"
          >
            <X />
          </Button>
        </div>
        <Textarea
          data-testid="memory-import-input"
          aria-label={t("Markdown memory backup")}
          rows={5}
          value={importText}
          onChange={(event) => onImportTextChange(event.target.value)}
          placeholder={t("Paste an exported Muse Memory Markdown file…")}
          className="muse-scrollbar mt-3 resize-y font-mono text-footnote"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            data-testid="memory-import-submit"
            disabled={busy}
            onClick={() => void onImport(importText)}
          >
            {t("Import memories")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="memory-import-file-button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            {t("Choose .md file")}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            data-testid="memory-import-file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              event.target.value = "";
              void onImportFile(file);
            }}
          />
        </div>
      </section>
    </Card>
  );
}
