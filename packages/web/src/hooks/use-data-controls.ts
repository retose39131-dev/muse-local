import { useCallback, useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

type BusyKind = "export-all" | "reset" | "memory-export" | "memory-import" | null;

export interface DataControlsNotice {
  kind: "ok" | "error";
  text: string;
}

function downloadBlob(content: string, mimeType: string, fileName: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function exportFileName(now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  return `muse-export-${stamp}.json`;
}

export function useDataControls() {
  const { t } = useI18n();
  const [busy, setBusy] = useState<BusyKind>(null);
  const [notice, setNotice] = useState<DataControlsNotice | null>(null);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");

  const exportAll = useCallback(async () => {
    if (busy) return;
    setBusy("export-all");
    setNotice(null);
    try {
      const bundle = await api.exportData();
      downloadBlob(
        JSON.stringify(bundle, null, 2),
        "application/json;charset=utf-8",
        exportFileName(new Date(bundle.exportedAt)),
      );
      setNotice({
        kind: "ok",
        text: t(
          "Exported {threads} chats, {memories} memories and {artifacts} artifacts. Secrets are never included.",
          {
            threads: bundle.threads.length,
            memories: bundle.memories.length,
            artifacts: bundle.artifacts.length,
          },
        ),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [busy, t]);

  const resetMuse = useCallback(async () => {
    if (busy) return;
    const confirmation = resetConfirmation.trim();
    if (!confirmation) {
      setNotice({ kind: "error", text: t("Type RESET or 重置 to confirm.") });
      return;
    }
    setBusy("reset");
    setNotice(null);
    try {
      const result = await api.resetData(confirmation);
      setResetConfirmation("");
      setNotice({
        kind: "ok",
        text: result.sandboxReset
          ? t(
              "Muse was reset. Chats, Memory, Goals, ideas, Feed, routines, Artifacts, System Files and Sandbox workspace were cleared.",
            )
          : t(
              "Muse was reset. Chats, Memory, Goals, ideas, Feed, routines, Artifacts and System Files were cleared.",
            ),
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("muse-data-reset"));
      }
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [busy, resetConfirmation, t]);

  const exportMemory = useCallback(async () => {
    if (busy) return;
    setBusy("memory-export");
    setNotice(null);
    try {
      const markdown = await api.exportMemoryMarkdown();
      downloadBlob(markdown, "text/markdown;charset=utf-8", "muse-memory.md");
      setNotice({ kind: "ok", text: t("Memory library exported as Markdown.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [busy, t]);

  const importMemory = useCallback(
    async (markdown: string) => {
      if (busy) return;
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      setBusy("memory-import");
      setNotice(null);
      try {
        const result = await api.importMemoryMarkdown({ markdown });
        setImportText("");
        setImportOpen(false);
        setNotice({
          kind: "ok",
          text: t("Imported {imported} memories ({skipped} duplicates skipped).", {
            imported: result.imported,
            skipped: result.skipped,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t],
  );

  const submitImport = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      await importMemory(importText);
    },
    [importMemory, importText],
  );

  const importFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        await importMemory(await file.text());
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        event.target.value = "";
      }
    },
    [importMemory],
  );

  return {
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
  };
}
