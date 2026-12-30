import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";

export interface MemoryNotice {
  kind: "ok" | "error";
  text: string;
}

export interface UseMemoryImportExportOptions {
  mountedRef: MutableRefObject<boolean>;
  busyRef: MutableRefObject<boolean>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setNotice: Dispatch<SetStateAction<MemoryNotice | null>>;
  runBusy: (task: () => Promise<void>) => Promise<void>;
  load: () => Promise<boolean>;
  formatError: (error: unknown) => string;
}

export function downloadMemoryMarkdown(markdown: string): void {
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "muse-memory.md";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

export function useMemoryImportExport({
  mountedRef,
  busyRef,
  setBusy,
  setNotice,
  runBusy,
  load,
  formatError,
}: UseMemoryImportExportOptions) {
  const { t } = useI18n();
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = useCallback(async () => {
    await runBusy(async () => {
      const markdown = await api.exportMemoryMarkdown();
      if (!mountedRef.current) return;
      downloadMemoryMarkdown(markdown);
      setNotice({ kind: "ok", text: t("Memory library exported as Markdown.") });
    });
  }, [mountedRef, runBusy, setNotice, t]);

  const executeImport = useCallback(
    async (markdown: string) => {
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      const result = await api.importMemoryMarkdown({ markdown });
      if (!mountedRef.current) return;
      const refreshed = await load();
      if (!mountedRef.current) return;
      setImportText("");
      setImportOpen(false);
      if (refreshed) {
        setNotice({
          kind: "ok",
          text: t("Imported {imported} memories ({skipped} duplicates skipped).", {
            imported: result.imported,
            skipped: result.skipped,
          }),
        });
      }
    },
    [load, mountedRef, setNotice, t],
  );

  const importMarkdown = useCallback(
    async (markdown: string) => {
      if (busyRef.current) return;
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      await runBusy(() => executeImport(markdown));
    },
    [busyRef, executeImport, runBusy, setNotice, t],
  );

  const handleImportFile = useCallback(
    async (file: File | null) => {
      if (!file || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        const text = await file.text();
        if (!mountedRef.current) return;
        await executeImport(text);
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: formatError(error) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [busyRef, executeImport, formatError, mountedRef, setBusy, setNotice],
  );

  return {
    importOpen,
    setImportOpen,
    importText,
    setImportText,
    fileInputRef,
    handleExport,
    importMarkdown,
    handleImportFile,
  };
}
