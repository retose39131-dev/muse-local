import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { MemoryCategory, MemoryDto, MemorySettingsResponse } from "@muse/shared";
import { api } from "../lib/api";
import { translateError, useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

function formatMemoryError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return translateError(error.message);
  }
  return translateError("Something went wrong");
}

export function useMemory() {
  const { t } = useI18n();
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [settings, setSettings] = useState<MemorySettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"" | MemoryCategory>("");
  const [createContent, setCreateContent] = useState("");
  const [createCategory, setCreateCategory] = useState<MemoryCategory>("fact");
  const [createPinned, setCreatePinned] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<MemoryCategory>("fact");
  const [editPinned, setEditPinned] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);

  const runBusy = useCallback(async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await task();
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: formatMemoryError(error) });
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const [listResult, settingsResult] = await Promise.all([
        api.memories(),
        api.memorySettings(),
      ]);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setMemories(listResult.memories);
      setSettings(settingsResult);
    } catch (error) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: formatMemoryError(error) });
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  useRealtimeEvents(["memory.updated"], () => {
    void load();
  });

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return memories.filter((memory) => {
      if (categoryFilter && memory.category !== categoryFilter) return false;
      if (needle && !memory.content.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [memories, search, categoryFilter]);

  const resetCreate = useCallback(() => {
    setCreateContent("");
    setCreateCategory("fact");
    setCreatePinned(false);
  }, []);

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busyRef.current) return;
      const content = createContent.trim();
      if (!content) {
        setNotice({ kind: "error", text: t("Enter memory content first.") });
        return;
      }
      await runBusy(async () => {
        const result = await api.createMemory({
          content,
          category: createCategory,
          pinned: createPinned,
          sourceThreadId: null,
        });
        if (!mountedRef.current) return;
        setMemories((current) => [result.memory, ...current]);
        resetCreate();
        setNotice({ kind: "ok", text: t("Memory added.") });
      });
    },
    [createCategory, createContent, createPinned, resetCreate, runBusy, t],
  );

  const beginEdit = useCallback((memory: MemoryDto) => {
    setEditingId(memory.id);
    setEditContent(memory.content);
    setEditCategory(memory.category);
    setEditPinned(memory.pinned);
    setNotice(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditContent("");
  }, []);

  const handleSaveEdit = useCallback(
    async (memoryId: number) => {
      if (busyRef.current) return;
      const content = editContent.trim();
      if (!content) {
        setNotice({ kind: "error", text: t("Memory content cannot be empty.") });
        return;
      }
      await runBusy(async () => {
        const result = await api.updateMemory(memoryId, {
          content,
          category: editCategory,
          pinned: editPinned,
        });
        if (!mountedRef.current) return;
        setMemories((current) =>
          current.map((memory) => (memory.id === memoryId ? result.memory : memory)),
        );
        cancelEdit();
        setNotice({ kind: "ok", text: t("Memory updated.") });
      });
    },
    [cancelEdit, editCategory, editContent, editPinned, runBusy, t],
  );

  const handleTogglePin = useCallback(
    async (memory: MemoryDto) => {
      await runBusy(async () => {
        const result = await api.updateMemory(memory.id, { pinned: !memory.pinned });
        if (!mountedRef.current) return;
        setMemories((current) =>
          current.map((item) => (item.id === memory.id ? result.memory : item)),
        );
        setNotice({
          kind: "ok",
          text: t(
            result.memory.pinned
              ? "Memory pinned to the core profile."
              : "Memory unpinned.",
          ),
        });
      });
    },
    [runBusy, t],
  );

  const handleDelete = useCallback(
    async (memory: MemoryDto) => {
      await runBusy(async () => {
        await api.deleteMemory(memory.id);
        if (!mountedRef.current) return;
        setMemories((current) => current.filter((item) => item.id !== memory.id));
        if (editingId === memory.id) cancelEdit();
        setNotice({ kind: "ok", text: t("Memory permanently forgotten.") });
      });
    },
    [cancelEdit, editingId, runBusy, t],
  );

  const handleExport = useCallback(async () => {
    await runBusy(async () => {
      const markdown = await api.exportMemoryMarkdown();
      if (!mountedRef.current) return;
      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "muse-memory.md";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice({ kind: "ok", text: t("Memory library exported as Markdown.") });
    });
  }, [runBusy, t]);

  const executeImport = useCallback(
    async (markdown: string) => {
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      const result = await api.importMemoryMarkdown({ markdown });
      if (!mountedRef.current) return;
      await load();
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
    [load, t],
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
    [executeImport, runBusy, t],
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
          setNotice({ kind: "error", text: formatMemoryError(error) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [executeImport],
  );

  return {
    memories, settings, loading, busy, notice,
    search, setSearch, categoryFilter, setCategoryFilter,
    createContent, setCreateContent, createCategory, setCreateCategory,
    createPinned, setCreatePinned, editingId, editContent, setEditContent,
    editCategory, setEditCategory, editPinned, setEditPinned,
    importOpen, setImportOpen, importText, setImportText,
    fileInputRef, visible, load, handleCreate, beginEdit, cancelEdit,
    handleSaveEdit, handleTogglePin, handleDelete, handleExport,
    importMarkdown, handleImportFile,
  };
}
