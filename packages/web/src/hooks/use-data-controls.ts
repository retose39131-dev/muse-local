import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export type DataControlsBusyKind =
  | "export-all"
  | "reset"
  | "memory-export"
  | "memory-import"
  | null;
type BusyKind = DataControlsBusyKind;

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
  const mountedRef = useRef(true);
  const busyRef = useRef<BusyKind>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const exportAll = useCallback(async () => {
    if (busyRef.current !== null) return;
    busyRef.current = "export-all";
    setBusy("export-all");
    setNotice(null);
    try {
      const bundle = await api.exportData();
      if (!mountedRef.current) return;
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
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, [t]);

  const resetMuse = useCallback(async () => {
    if (busyRef.current !== null) return;
    const confirmation = resetConfirmation.trim();
    if (!confirmation) {
      setNotice({ kind: "error", text: t("Type RESET to confirm.") });
      return;
    }
    busyRef.current = "reset";
    setBusy("reset");
    setNotice(null);
    try {
      const result = await api.resetData(confirmation);
      if (!mountedRef.current) return;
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
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, [resetConfirmation, t]);

  const exportMemory = useCallback(async () => {
    if (busyRef.current !== null) return;
    busyRef.current = "memory-export";
    setBusy("memory-export");
    setNotice(null);
    try {
      const markdown = await api.exportMemoryMarkdown();
      if (!mountedRef.current) return;
      downloadBlob(markdown, "text/markdown;charset=utf-8", "muse-memory.md");
      setNotice({ kind: "ok", text: t("Memory library exported as Markdown.") });
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, [t]);

  const executeMemoryImport = useCallback(
    async (markdown: string) => {
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      const result = await api.importMemoryMarkdown({ markdown });
      if (!mountedRef.current) return;
      setImportText("");
      setImportOpen(false);
      setNotice({
        kind: "ok",
        text: t("Imported {imported} memories ({skipped} duplicates skipped).", {
          imported: result.imported,
          skipped: result.skipped,
        }),
      });
    },
    [t],
  );

  const importMemory = useCallback(
    async (markdown: string) => {
      if (busyRef.current !== null) return;
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      busyRef.current = "memory-import";
      setBusy("memory-import");
      setNotice(null);
      try {
        await executeMemoryImport(markdown);
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = null;
        if (mountedRef.current) setBusy(null);
      }
    },
    [executeMemoryImport, t],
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
      const input = event.target;
      const file = input.files?.[0];
      if (!file) return;
      if (busyRef.current !== null) {
        input.value = "";
        return;
      }
      busyRef.current = "memory-import";
      setBusy("memory-import");
      setNotice(null);
      input.value = "";
      try {
        const text = await file.text();
        if (!mountedRef.current) return;
        await executeMemoryImport(text);
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = null;
        if (mountedRef.current) setBusy(null);
      }
    },
    [executeMemoryImport],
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
