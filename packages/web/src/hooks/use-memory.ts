import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  MemoryCategory,
  MemoryDto,
  MemorySettingsResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export function useMemory() {
  const { t } = useI18n();
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [settings, setSettings] = useState<MemorySettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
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

  const load = useCallback(async () => {
    try {
      const [listResult, settingsResult] = await Promise.all([
        api.memories(),
        api.memorySettings(),
      ]);
      setMemories(listResult.memories);
      setSettings(settingsResult);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(["memory.updated"], () => {
    void load();
  });

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return memories.filter((memory) => {
      if (categoryFilter && memory.category !== categoryFilter) return false;
      if (needle && !memory.content.toLowerCase().includes(needle)) {
        return false;
      }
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
      if (busy) return;
      const content = createContent.trim();
      if (!content) {
        setNotice({ kind: "error", text: t("Enter memory content first.") });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.createMemory({
          content,
          category: createCategory,
          pinned: createPinned,
          sourceThreadId: null,
        });
        setMemories((current) => [result.memory, ...current]);
        resetCreate();
        setNotice({ kind: "ok", text: t("Memory added.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, createCategory, createContent, createPinned, resetCreate, t],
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
      if (busy) return;
      const content = editContent.trim();
      if (!content) {
        setNotice({
          kind: "error",
          text: t("Memory content cannot be empty."),
        });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.updateMemory(memoryId, {
          content,
          category: editCategory,
          pinned: editPinned,
        });
        setMemories((current) =>
          current.map((memory) =>
            memory.id === memoryId ? result.memory : memory,
          ),
        );
        cancelEdit();
        setNotice({ kind: "ok", text: t("Memory updated.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, cancelEdit, editCategory, editContent, editPinned, t],
  );

  const handleTogglePin = useCallback(
    async (memory: MemoryDto) => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.updateMemory(memory.id, {
          pinned: !memory.pinned,
        });
        setMemories((current) =>
          current.map((item) =>
            item.id === memory.id ? result.memory : item,
          ),
        );
        setNotice({
          kind: "ok",
          text: t(
            result.memory.pinned
              ? "Memory pinned to the core profile."
              : "Memory unpinned.",
          ),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, t],
  );

  const handleDelete = useCallback(
    async (memory: MemoryDto) => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      try {
        await api.deleteMemory(memory.id);
        setMemories((current) =>
          current.filter((item) => item.id !== memory.id),
        );
        if (editingId === memory.id) cancelEdit();
        setNotice({ kind: "ok", text: t("Memory permanently forgotten.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, cancelEdit, editingId, t],
  );

  const handleExport = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const markdown = await api.exportMemoryMarkdown();
      const blob = new Blob([markdown], {
        type: "text/markdown;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "muse-memory.md";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice({
        kind: "ok",
        text: t("Memory library exported as Markdown."),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  const importMarkdown = useCallback(
    async (markdown: string) => {
      if (!markdown.trim()) {
        setNotice({ kind: "error", text: t("Paste Markdown to import.") });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const result = await api.importMemoryMarkdown({ markdown });
        await load();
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
        setBusy(false);
      }
    },
    [load, t],
  );

  const handleImportFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      try {
        const text = await file.text();
        await importMarkdown(text);
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [importMarkdown],
  );

  return {
    memories,
    settings,
    loading,
    busy,
    notice,
    search,
    setSearch,
    categoryFilter,
    setCategoryFilter,
    createContent,
    setCreateContent,
    createCategory,
    setCreateCategory,
    createPinned,
    setCreatePinned,
    editingId,
    editContent,
    setEditContent,
    editCategory,
    setEditCategory,
    editPinned,
    setEditPinned,
    importOpen,
    setImportOpen,
    importText,
    setImportText,
    fileInputRef,
    visible,
    load,
    handleCreate,
    beginEdit,
    cancelEdit,
    handleSaveEdit,
    handleTogglePin,
    handleDelete,
    handleExport,
    importMarkdown,
    handleImportFile,
  };
}
