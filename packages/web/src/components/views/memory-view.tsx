import { Brain, Download, RefreshCw, Search, Upload } from "lucide-react";
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  type MemoryCategory,
} from "@muse/shared";
import { useMemory } from "../../hooks/use-memory";
import { useI18n } from "../../lib/i18n";
import { MemoryCard } from "../memory/memory-card";
import { MemoryCreateForm } from "../memory/memory-create-form";
import { MemoryImportPanel } from "../memory/memory-import-panel";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Select } from "../ui/select";

export function MemoryView() {
  const { t } = useI18n();
  const {
    memories, settings, loading, busy, notice, search, setSearch,
    categoryFilter, setCategoryFilter, createContent, setCreateContent,
    createCategory, setCreateCategory, createPinned, setCreatePinned,
    editingId, editContent, setEditContent, editCategory, setEditCategory,
    editPinned, setEditPinned, importOpen, setImportOpen, importText,
    setImportText, fileInputRef, visible, load, handleCreate, beginEdit,
    cancelEdit, handleSaveEdit, handleTogglePin, handleDelete, handleExport,
    importMarkdown, handleImportFile,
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
            >
              <Download data-icon="inline-start" />
              {t("Export Markdown")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="memory-import-toggle"
              disabled={busy}
              onClick={() => setImportOpen((value) => !value)}
            >
              <Upload data-icon="inline-start" />
              {t("Import Markdown")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("Refresh memories")}
              disabled={busy}
              onClick={() => void load()}
            >
              <RefreshCw data-icon="inline-start" />
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-text-secondary">
          <Badge tone="outline" size="md">
            {t("{count} memories", { count: memories.length })}
          </Badge>
          <Badge tone="outline" size="md">
            {t("{count} pinned", {
              count: memories.filter((memory) => memory.pinned).length,
            })}
          </Badge>
          <Badge
            data-testid="memory-auto-extract-status"
            tone={settings?.autoExtract ? "success" : "neutral"}
            size="md"
          >
            {t("Auto-extract")} {t(settings?.autoExtract ? "on" : "off")}
          </Badge>
          {settings?.embedding.configured ? (
            <Badge
              data-testid="memory-embedding-status"
              tone="accent"
              size="md"
            >
              {t("Hybrid search on")}
            </Badge>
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
          <MemoryImportPanel
            importText={importText}
            busy={busy}
            fileInputRef={fileInputRef}
            onImportTextChange={setImportText}
            onImport={importMarkdown}
            onImportFile={handleImportFile}
            onClose={() => setImportOpen(false)}
          />
        ) : null}

        <div className="mt-7 grid gap-3 sm:grid-cols-[1fr_180px]">
          <InputGroup>
            <InputGroupAddon align="start" className="pl-2">
              <Search className="size-4 text-text-tertiary" aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              data-testid="memory-search"
              aria-label={t("Search memories")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search memories…")}
              className="h-10 rounded-xl pl-9 pr-3"
            />
          </InputGroup>
          <Select
            data-testid="memory-category-filter"
            aria-label={t("Filter by category")}
            value={categoryFilter}
            onChange={(event) =>
              setCategoryFilter(event.target.value as "" | MemoryCategory)
            }
            className="flex h-10 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
          >
            <option value="">{t("All categories")}</option>
            {MEMORY_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(MEMORY_CATEGORY_LABELS[category])}
              </option>
            ))}
          </Select>
        </div>

        <MemoryCreateForm
          content={createContent}
          category={createCategory}
          pinned={createPinned}
          busy={busy}
          onContentChange={setCreateContent}
          onCategoryChange={setCreateCategory}
          onPinnedChange={setCreatePinned}
          onSubmit={handleCreate}
        />

        <section aria-label={t("Memory entries")} className="mt-5 flex flex-col gap-2.5">
          {loading ? (
            <p className="text-xs text-text-tertiary">{t("Loading Memory…")}</p>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={Brain}
              description={t(
                memories.length === 0
                  ? "No memories yet. Add one above or let Muse distill them after Runs."
                  : "No memories match this filter.",
              )}
              className="rounded-2xl border border-dashed border-fill-divider"
            />
          ) : (
            visible.map((memory) => (
              <MemoryCard
                key={memory.id}
                memory={memory}
                editing={editingId === memory.id}
                busy={busy}
                editContent={editContent}
                editCategory={editCategory}
                editPinned={editPinned}
                onEditContentChange={setEditContent}
                onEditCategoryChange={setEditCategory}
                onEditPinnedChange={setEditPinned}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={cancelEdit}
                onTogglePin={handleTogglePin}
                onBeginEdit={beginEdit}
                onDelete={handleDelete}
              />
            ))
          )}
        </section>
      </div>
    </div>
  );
}
