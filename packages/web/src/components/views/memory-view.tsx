import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import { Select } from "../ui/select";
import {
  Brain,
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
import { MEMORY_CATEGORIES, MEMORY_CATEGORY_LABELS, type MemoryCategory } from "@muse/shared";
import { useMemory } from "../../hooks/use-memory";
import { useI18n, localeCode } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";

const CATEGORY_STYLES: Record<MemoryCategory, string> = {
  preference: "border-accent bg-accent-soft text-accent",
  fact: "border-fill-divider bg-fill-secondary text-text-secondary",
  contact: "border-transparent bg-status-success-tint text-text-success",
  goal: "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
  rule: "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive",
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

export function MemoryView() {
  const { t } = useI18n();
  const {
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
  } = useMemory();

  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl border border-fill-divider bg-fill-primary text-text-secondary shadow-sm">
            <Brain className="size-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
              {t("Shared across every Thread")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[34px]">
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
              <Download className="size-3.5" />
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
              <Upload className="size-3.5" />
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
              <RefreshCw className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-text-secondary">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-fill-divider bg-fill-primary px-2.5 py-1">
            {t("{count} memories", { count: memories.length })}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-fill-divider bg-fill-primary px-2.5 py-1">
            {t("{count} pinned", { count: memories.filter((memory) => memory.pinned).length })}
          </span>
          <span
            data-testid="memory-auto-extract-status"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1",
              settings?.autoExtract
                ? "border-transparent bg-status-success-tint text-text-success"
                : "border-fill-divider bg-fill-secondary text-text-secondary",
            )}
          >
            {t("Auto-extract")} {t(settings?.autoExtract ? "on" : "off")}
          </span>
          {settings?.embedding.configured ? (
            <span
              data-testid="memory-embedding-status"
              className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-1 text-accent"
            >
              {t("Hybrid search on")}
            </span>
          ) : null}
        </div>

        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-text-secondary">
          {t(
            "Pinned entries form the core profile injected into every reasoning step. Other memories are retrieved by SQLite FTS5 and, when a cloud embedding model is configured, hybrid vector ranking.",
          )}
        </p>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="memory-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        {importOpen ? (
          <section
            data-testid="memory-import-panel"
            className="mt-4 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
          >
            <div className="flex items-center gap-2">
              <Upload className="size-3.5 text-text-tertiary" />
              <h2 className="text-[12.5px] font-semibold text-text-primary">
                {t("Import Markdown")}
              </h2>
              <button
                type="button"
                aria-label={t("Close import panel")}
                onClick={() => setImportOpen(false)}
                className="ml-auto inline-flex size-6 items-center justify-center rounded-md text-text-tertiary hover:bg-fill-secondary"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <Textarea
              data-testid="memory-import-input"
              aria-label={t("Markdown memory backup")}
              rows={5}
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              placeholder={t("Paste an exported Muse Memory Markdown file…")}
              className="muse-scrollbar mt-3 block w-full resize-y rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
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
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" />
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
            <Select
              data-testid="memory-category-filter"
              aria-label={t("Filter by category")}
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value as "" | MemoryCategory)}
              className="flex h-10 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            >
              <option value="">{t("All categories")}</option>
              {MEMORY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(MEMORY_CATEGORY_LABELS[category])}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <form
          data-testid="memory-create-form"
          onSubmit={handleCreate}
          className="mt-4 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
        >
          <div className="flex items-center gap-2">
            <Plus className="size-3.5 text-text-tertiary" />
            <h2 className="text-[12.5px] font-semibold text-text-primary">{t("Add a memory")}</h2>
          </div>
          <label className="mt-3 block">
            <span className="sr-only">{t("New memory content")}</span>
            <Textarea
              data-testid="memory-create-content"
              aria-label={t("New memory content")}
              rows={2}
              value={createContent}
              onChange={(event) => setCreateContent(event.target.value)}
              placeholder={t("e.g. Owner prefers concise answers with concrete next steps.")}
              className="muse-scrollbar block w-full resize-none rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 text-[13.5px] leading-6 text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <Select
              data-testid="memory-create-category"
              aria-label={t("New memory category")}
              value={createCategory}
              onChange={(event) => setCreateCategory(event.target.value as MemoryCategory)}
              className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-3 text-[13px] text-text-primary outline-none focus:border-accent"
            >
              {MEMORY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(MEMORY_CATEGORY_LABELS[category])}
                </option>
              ))}
            </Select>
            <Field orientation="horizontal" className="gap-1.5">
              <Checkbox
                id="memory-create-pinned"
                testId="memory-create-pinned"
                checked={createPinned}
                onCheckedChange={setCreatePinned}
                ariaLabel={t("Pin to core profile")}
              />
              <FieldLabel
                htmlFor="memory-create-pinned"
                className="cursor-pointer text-[12px] font-normal text-text-secondary"
              >
                {t("Pin to core profile")}
              </FieldLabel>
            </Field>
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
            <p className="text-xs text-text-tertiary">{t("Loading Memory…")}</p>
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-fill-divider px-4 py-6 text-center text-[12.5px] text-text-tertiary">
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
                    "rounded-2xl border bg-fill-primary p-3.5 shadow-sm backdrop-blur transition",
                    memory.pinned ? "border-accent" : "border-fill-divider",
                  )}
                >
                  {editing ? (
                    <div data-testid="memory-edit-form">
                      <Textarea
                        data-testid="memory-edit-content"
                        aria-label={t("Edit memory content")}
                        rows={2}
                        value={editContent}
                        onChange={(event) => setEditContent(event.target.value)}
                        className="muse-scrollbar block w-full resize-none rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 text-[13.5px] leading-6 text-text-primary outline-none focus:border-accent"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Select
                          data-testid="memory-edit-category"
                          aria-label={t("Edit memory category")}
                          value={editCategory}
                          onChange={(event) =>
                            setEditCategory(event.target.value as MemoryCategory)
                          }
                          className="h-8 rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12.5px]"
                        >
                          {MEMORY_CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {t(MEMORY_CATEGORY_LABELS[category])}
                            </option>
                          ))}
                        </Select>
                        <Field orientation="horizontal" className="gap-1.5">
                          <Checkbox
                            id="memory-edit-pinned"
                            testId="memory-edit-pinned"
                            checked={editPinned}
                            onCheckedChange={setEditPinned}
                            ariaLabel={t("Pinned")}
                          />
                          <FieldLabel
                            htmlFor="memory-edit-pinned"
                            className="cursor-pointer text-[11.5px] font-normal text-text-secondary"
                          >
                            {t("Pinned")}
                          </FieldLabel>
                        </Field>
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
                          <span className="inline-flex items-center gap-1 rounded-full border border-accent bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent">
                            <Pin className="size-2.5" />
                            {t("Core profile")}
                          </span>
                        ) : null}
                        <div className="ml-auto flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            data-testid="memory-pin"
                            aria-label={t(memory.pinned ? "Unpin memory" : "Pin memory")}
                            title={t(memory.pinned ? "Unpin memory" : "Pin memory")}
                            disabled={busy}
                            onClick={() => void handleTogglePin(memory)}
                            className="size-7"
                          >
                            {memory.pinned ? (
                              <PinOff className="size-3.5" />
                            ) : (
                              <Pin className="size-3.5" />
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
                            className="size-7"
                          >
                            <Pencil className="size-3.5" />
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
                            className="size-7 text-text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                      <p
                        data-testid="memory-content"
                        className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-6 text-text-primary"
                      >
                        {memory.content}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-text-tertiary">
                        <span>
                          {memory.sourceThreadId
                            ? `${t("Thread")} ${memory.sourceThreadId}`
                            : t("Added manually")}
                        </span>
                        <span>
                          {t("Updated")} {formatTimestamp(memory.updatedAt)}
                        </span>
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
