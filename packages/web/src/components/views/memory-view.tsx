import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Brain,
  Check,
  Download,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  type MemoryCategory,
  type MemoryDto,
  type MemorySettingsResponse,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import {  translateError, useI18n, localeCode  } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const CATEGORY_STYLES: Record<MemoryCategory, string> = {
  preference:
    "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300",
  fact: "border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  contact:
    "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  goal: "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  rule: "border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

export function MemoryView() {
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

  const resetCreate = () => {
    setCreateContent("");
    setCreateCategory("fact");
    setCreatePinned(false);
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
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
  };

  const beginEdit = (memory: MemoryDto) => {
    setEditingId(memory.id);
    setEditContent(memory.content);
    setEditCategory(memory.category);
    setEditPinned(memory.pinned);
    setNotice(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditContent("");
  };

  const handleSaveEdit = async (memoryId: number) => {
    if (busy) return;
    const content = editContent.trim();
    if (!content) {
      setNotice({ kind: "error", text: t("Memory content cannot be empty.") });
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
  };

  const handleTogglePin = async (memory: MemoryDto) => {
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
  };

  const handleDelete = async (memory: MemoryDto) => {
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
  };

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const markdown = await api.exportMemoryMarkdown();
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
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const importMarkdown = async (markdown: string) => {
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
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await importMarkdown(text);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  };

  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/35 via-fuchsia-100/20 to-transparent blur-3xl dark:from-violet-700/12 dark:via-fuchsia-800/8" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200/80 bg-white text-zinc-700 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200">
            <Brain className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
              {t("Shared across every Thread")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[34px] dark:text-white">
              {t("Memory")}
            </h1>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="memory-export"
              disabled={busy}
              onClick={() => void handleExport()}
              className="h-9 rounded-xl"
            >
              <Download className="h-3.5 w-3.5" />
              {t("Export Markdown")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="memory-import-toggle"
              disabled={busy}
              onClick={() => setImportOpen((value) => !value)}
              className="h-9 rounded-xl"
            >
              <Upload className="h-3.5 w-3.5" />
              {t("Import Markdown")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("Refresh memories")}
              disabled={busy}
              onClick={() => void load()}
              className="h-9 rounded-xl"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/70 px-2.5 py-1 dark:border-white/10 dark:bg-white/[0.04]">
            {t("{count} memories", { count: memories.length })}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/70 px-2.5 py-1 dark:border-white/10 dark:bg-white/[0.04]">
            {t("{count} pinned", { count: memories.filter((memory) => memory.pinned).length })}
          </span>
          <span
            data-testid="memory-auto-extract-status"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1",
              settings?.autoExtract
                ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-zinc-200/80 bg-zinc-100/70 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400",
            )}
          >
            {t("Auto-extract")} {t(settings?.autoExtract ? "on" : "off")}
          </span>
          {settings?.embedding.configured ? (
            <span
              data-testid="memory-embedding-status"
              className="inline-flex items-center gap-1.5 rounded-full border border-violet-200/70 bg-violet-50/80 px-2.5 py-1 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300"
            >
              {t("Hybrid search on")}
            </span>
          ) : null}
        </div>

        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-zinc-500 dark:text-zinc-400">
          {t("Pinned entries form the core profile injected into every reasoning step. Other memories are retrieved by SQLite FTS5 and, when a cloud embedding model is configured, hybrid vector ranking.")}
        </p>

        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="memory-notice"
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            {t(notice.text)}
          </p>
        ) : null}

        {importOpen ? (
          <section
            data-testid="memory-import-panel"
            className="mt-4 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="flex items-center gap-2">
              <Upload className="h-3.5 w-3.5 text-zinc-400" />
              <h2 className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
                {t("Import Markdown")}
              </h2>
              <button
                type="button"
                aria-label={t("Close import panel")}
                onClick={() => setImportOpen(false)}
                className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              data-testid="memory-import-input"
              aria-label={t("Markdown memory backup")}
              rows={5}
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              placeholder={t("Paste an exported Muse Memory Markdown file…")}
              className="muse-scrollbar mt-3 block w-full resize-y rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[12px] leading-5 text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                data-testid="memory-import-submit"
                disabled={busy}
                onClick={() => void importMarkdown(importText)}
                className="h-8 rounded-lg"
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
                className="h-8 rounded-lg"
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
                  void handleImportFile(file);
                }}
              />
            </div>
          </section>
        ) : null}

        <div className="mt-7 grid gap-3 sm:grid-cols-[1fr_180px]">
          <label className="relative block">
            <span className="sr-only">{t("Search memories")}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <Input
              data-testid="memory-search"
              aria-label={t("Search memories")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search memories…")}
              className="h-10 rounded-xl pl-9"
            />
          </label>
          <label className="block">
            <span className="sr-only">{t("Filter by category")}</span>
            <select
              data-testid="memory-category-filter"
              aria-label={t("Filter by category")}
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value as "" | MemoryCategory)
              }
              className="flex h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="">{t("All categories")}</option>
              {MEMORY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(MEMORY_CATEGORY_LABELS[category])}
                </option>
              ))}
            </select>
          </label>
        </div>

        <form
          data-testid="memory-create-form"
          onSubmit={handleCreate}
          className="mt-4 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-3.5 w-3.5 text-zinc-400" />
            <h2 className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
              {t("Add a memory")}
            </h2>
          </div>
          <label className="mt-3 block">
            <span className="sr-only">{t("New memory content")}</span>
            <textarea
              data-testid="memory-create-content"
              aria-label={t("New memory content")}
              rows={2}
              value={createContent}
              onChange={(event) => setCreateContent(event.target.value)}
              placeholder={t("e.g. Owner prefers concise answers with concrete next steps.")}
              className="muse-scrollbar block w-full resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-[13.5px] leading-6 text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <select
              data-testid="memory-create-category"
              aria-label={t("New memory category")}
              value={createCategory}
              onChange={(event) =>
                setCreateCategory(event.target.value as MemoryCategory)
              }
              className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-[13px] text-zinc-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {MEMORY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(MEMORY_CATEGORY_LABELS[category])}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-[12px] text-zinc-500 dark:text-zinc-400">
              <input
                type="checkbox"
                data-testid="memory-create-pinned"
                checked={createPinned}
                onChange={(event) => setCreatePinned(event.target.checked)}
                className="h-3.5 w-3.5 accent-violet-600"
              />
              {t("Pin to core profile")}
            </label>
            <Button
              type="submit"
              size="sm"
              data-testid="memory-create-submit"
              disabled={busy}
              className="ml-auto h-8 rounded-lg"
            >
              {t("Add memory")}
            </Button>
          </div>
        </form>

        <section aria-label={t("Memory entries")} className="mt-5 flex flex-col gap-2.5">
          {loading ? (
            <p className="text-xs text-zinc-400">{t("Loading Memory…")}</p>
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-6 text-center text-[12.5px] text-zinc-400 dark:border-white/10 dark:text-zinc-500">
              {t(
                memories.length === 0
                  ? "No memories yet. Add one above or let Muse distill them after Runs."
                  : "No memories match this filter.",
              )}
            </div>
          ) : (
            visible.map((memory) => {
              const editing = editingId === memory.id;
              return (
                <article
                  key={memory.id}
                  data-testid="memory-card"
                  data-memory-id={memory.id}
                  data-category={memory.category}
                  data-pinned={memory.pinned ? "true" : "false"}
                  className={cn(
                    "rounded-2xl border bg-white/75 p-3.5 shadow-sm backdrop-blur transition dark:bg-white/[0.03]",
                    memory.pinned
                      ? "border-violet-200/90 dark:border-violet-500/30"
                      : "border-zinc-200/80 dark:border-white/[0.08]",
                  )}
                >
                  {editing ? (
                    <div data-testid="memory-edit-form">
                      <textarea
                        data-testid="memory-edit-content"
                        aria-label={t("Edit memory content")}
                        rows={2}
                        value={editContent}
                        onChange={(event) => setEditContent(event.target.value)}
                        className="muse-scrollbar block w-full resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-[13.5px] leading-6 text-zinc-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <select
                          data-testid="memory-edit-category"
                          aria-label={t("Edit memory category")}
                          value={editCategory}
                          onChange={(event) =>
                            setEditCategory(event.target.value as MemoryCategory)
                          }
                          className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-[12.5px] dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                        >
                          {MEMORY_CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {t(MEMORY_CATEGORY_LABELS[category])}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                          <input
                            type="checkbox"
                            data-testid="memory-edit-pinned"
                            checked={editPinned}
                            onChange={(event) =>
                              setEditPinned(event.target.checked)
                            }
                            className="h-3.5 w-3.5 accent-violet-600"
                          />
                          {t("Pinned")}
                        </label>
                        <div className="ml-auto flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            data-testid="memory-edit-save"
                            disabled={busy}
                            onClick={() => void handleSaveEdit(memory.id)}
                            className="h-8 rounded-lg"
                          >
                            {t("Save")}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={cancelEdit}
                            className="h-8 rounded-lg"
                          >
                            {t("Cancel")}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                            CATEGORY_STYLES[memory.category],
                          )}
                        >
                          {t(MEMORY_CATEGORY_LABELS[memory.category])}
                        </span>
                        {memory.pinned ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-200/80 bg-violet-50 px-2 py-0.5 text-[10.5px] font-medium text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300">
                            <Pin className="h-2.5 w-2.5" />
                            {t("Core profile")}
                          </span>
                        ) : null}
                        <div className="ml-auto flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-testid="memory-pin"
                            aria-label={
                              t(memory.pinned ? "Unpin memory" : "Pin memory")
                            }
                            title={
                              t(memory.pinned ? "Unpin memory" : "Pin memory")
                            }
                            disabled={busy}
                            onClick={() => void handleTogglePin(memory)}
                            className="h-7 w-7"
                          >
                            {memory.pinned ? (
                              <PinOff className="h-3.5 w-3.5" />
                            ) : (
                              <Pin className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-testid="memory-edit"
                            aria-label={t("Edit memory")}
                            disabled={busy}
                            onClick={() => beginEdit(memory)}
                            className="h-7 w-7"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-testid="memory-delete"
                            aria-label={t("Forget memory permanently")}
                            title={t("Forget memory permanently")}
                            disabled={busy}
                            onClick={() => void handleDelete(memory)}
                            className="h-7 w-7 text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <p
                        data-testid="memory-content"
                        className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-6 text-zinc-800 dark:text-zinc-100"
                      >
                        {memory.content}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                        <span>
                          {memory.sourceThreadId
                            ? `${t("Thread")} ${memory.sourceThreadId}`
                            : t("Added manually")}
                        </span>
                        <span>{t("Updated")} {formatTimestamp(memory.updatedAt)}</span>
                      </div>
                    </>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
}
