import { useEffect, useMemo, useState } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Checkbox } from "../ui/checkbox";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { EmptyState } from "../ui/empty-state";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { SelectionToolbar } from "../ui/selection-toolbar";
import { Skeleton } from "../ui/skeleton";
import { ArrowUpDown, Download, Eye, FileText, Film, Music2, Plus, Trash2 } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useArtifactHtml, useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useLibrary, type LibraryFilter } from "../../hooks/use-library";
import { triggerDownload } from "../../lib/download";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { formatBytes } from "../../lib/format";
import { useI18n, localeCode } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { useContextMenu } from "../../hooks/use-context-menu";
import { ARTIFACT_KIND_LABELS, ArtifactPreviewModal } from "../artifact-preview";
import { SystemFilesWorkspace, type SystemFilesWorkspaceProps } from "./system-files-workspace";
import { WorkspaceHeader } from "../common/workspace-header";

export type { LibraryFilter };

const CREATE_SPACE_LIBRARY_PROMPT =
  "请在我的资源库中创建一个新的空间（Space），并直接调用 create_space 工具发布到资源库的「空间」。";

const LIBRARY_SECTIONS: Record<
  LibraryFilter,
  { title: string; createLabel: string; prompt: string }
> = {
  all: {
    title: "All artifacts",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
  },
  web: {
    title: "Spaces",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
  },
  documents: {
    title: "Documents",
    createLabel: "Create document",
    prompt:
      "请在我的资源库中创建一份新的文档（Document），并直接调用 create_document 工具发布一份 Markdown 文档到资源库的「文档」。",
  },
  images: {
    title: "Images",
    createLabel: "Create image",
    prompt: "请在我的资源库中创建一张新的图片，并发布到资源库的「图片」。",
  },
  videos: {
    title: "Videos",
    createLabel: "Create video",
    prompt: "请在我的资源库中创建一个新的视频，并发布到资源库的「视频」。",
  },
  podcasts: {
    title: "Podcasts",
    createLabel: "Create podcast",
    prompt: "请在我的资源库中创建一个新的播客，并发布到资源库的「播客」。",
  },
  system: {
    title: "System files",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
  },
};

type LibrarySortMode = "newest" | "oldest" | "name-asc" | "name-desc" | "size";

const SORT_OPTIONS: Array<{ id: LibrarySortMode; label: string }> = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "name-asc", label: "Name A-Z" },
  { id: "name-desc", label: "Name Z-A" },
  { id: "size", label: "File size" },
];

function sortArtifacts(artifacts: ArtifactDto[], mode: LibrarySortMode): ArtifactDto[] {
  const sorted = [...artifacts];
  sorted.sort((a, b) => {
    switch (mode) {
      case "newest":
        return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
      case "name-asc":
        return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
      case "name-desc":
        return b.title.localeCompare(a.title) || b.id.localeCompare(a.id);
      case "size":
        return b.size - a.size || a.title.localeCompare(b.title);
    }
  });
  return sorted;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(localeCode(), { month: "short", day: "numeric" });
}

function ArtifactGridCard({
  artifact,
  onOpen,
  onDelete,
  deleting,
  selecting,
  selected,
  onToggleSelect,
}: {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
}) {
  const { t } = useI18n();
  const snippet = useArtifactSnippet(artifact);
  const isHtml = isHtmlArtifact(artifact);
  const htmlPreview = useArtifactHtml(artifact);
  const menu = useContextMenu();
  const KindIcon = artifactKindIcon(artifact.kind);

  return (
    <article
      data-testid="library-artifact-card"
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      data-selected={selected ? "true" : "false"}
      onContextMenu={(event) => menu.openAt(event)}
      onClick={selecting ? () => onToggleSelect() : undefined}
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-[20px] border bg-fill-primary shadow-elevation-1 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-elevation-2",
        selecting && "cursor-pointer",
        selected ? "border-text-primary ring-2 ring-text-primary/25" : "border-fill-divider",
      )}
    >
      {selecting ? (
        <>
          <span className="absolute left-2 top-2 z-30 inline-flex">
            <Checkbox
              checked={selected}
              onCheckedChange={() => onToggleSelect()}
              ariaLabel={`${t("Select")} ${artifact.title}`}
              testId="library-artifact-checkbox"
            />
          </span>
          <div
            data-testid="library-artifact-select-overlay"
            aria-hidden="true"
            className="absolute inset-0 z-20 cursor-pointer rounded-[20px] bg-transparent"
          />
        </>
      ) : null}
      {isHtml ? (
        <div className="relative block w-full">
          <div
            data-testid="library-artifact-html-card-preview"
            className="relative aspect-[4/3] w-full overflow-hidden bg-fill-primary"
          >
            <iframe
              data-testid="library-artifact-card-iframe"
              sandbox="allow-scripts"
              srcDoc={htmlPreview ?? ""}
              title={artifact.title}
              referrerPolicy="no-referrer"
              className="size-full border-0"
            />
            <button
              type="button"
              data-testid="library-artifact-card-open"
              disabled={selecting}
              onClick={onOpen}
              aria-label={`${t("preview")} ${artifact.title}`}
              className="absolute right-2 top-2 z-10 inline-flex size-7 items-center justify-center rounded-full bg-fill-blur-thick text-text-primary shadow-elevation-1 backdrop-blur-[36px] transition-colors duration-150 hover:bg-fill-primary"
            >
              <Eye className="size-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          data-testid="library-artifact-card-open"
          disabled={selecting}
          onClick={onOpen}
          className="block w-full text-left"
        >
          <div
            className={cn(
              "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden",
              artifact.kind === "markdown" && "bg-fill-secondary",
              artifact.kind === "code" && "bg-fill-inverted",
              artifact.kind === "image" && "bg-fill-secondary",
              artifact.kind === "audio" && "bg-fill-secondary",
              artifact.kind === "video" && "bg-fill-inverted",
              artifact.kind === "csv" && "bg-fill-secondary",
              artifact.kind === "pdf" && "bg-fill-secondary",
              artifact.kind === "other" && "bg-fill-secondary",
            )}
          >
            {artifact.kind === "image" ? (
              <img
                src={artifactContentUrl(artifact.id)}
                alt={artifact.title}
                className="size-full object-cover"
              />
            ) : artifact.kind === "markdown" ? (
              <div className="size-full overflow-hidden p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
                  {artifact.title.slice(0, 40)}
                </p>
                <p className="mt-2 line-clamp-4 font-serif text-[19px] font-semibold leading-[1.15] tracking-[-0.02em] text-text-primary">
                  {snippet?.replace(/^#+\s*/gm, "").trim() || artifact.title}
                </p>
              </div>
            ) : artifact.kind === "code" ? (
              <pre className="muse-scrollbar size-full overflow-hidden whitespace-pre-wrap p-4 font-mono text-[9.5px] leading-4 text-fill-primary">
                {snippet || artifact.fileName}
              </pre>
            ) : artifact.kind === "audio" ? (
              <div className="flex flex-col items-center gap-2 text-text-secondary">
                <Music2 className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">
                  {t(ARTIFACT_KIND_LABELS.audio)}
                </span>
              </div>
            ) : artifact.kind === "video" ? (
              <div className="flex flex-col items-center gap-2 text-fill-primary/90">
                <Film className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">
                  {t(ARTIFACT_KIND_LABELS.video)}
                </span>
              </div>
            ) : artifact.kind === "csv" ? (
              <div className="size-full p-4">
                <div className="grid grid-cols-3 gap-1">
                  {Array.from({ length: 9 }).map((_, index) => (
                    <span
                      key={index}
                      className="h-4 rounded bg-accent-soft"
                      style={{ opacity: 0.45 + (index % 3) * 0.18 }}
                    />
                  ))}
                </div>
                <p className="mt-3 line-clamp-2 font-mono text-[10px] text-text-secondary">
                  {snippet || artifact.title}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-text-tertiary">
                <FileText className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">{artifact.kind}</span>
              </div>
            )}
          </div>
        </button>
      )}
      <div className="flex items-center gap-2.5 p-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-12 bg-fill-secondary text-text-secondary">
          <KindIcon className="size-4" />
        </span>
        <button
          type="button"
          disabled={selecting}
          onClick={onOpen}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate text-footnote-medium text-text-primary">
            {artifact.title}
          </span>
          <span className="mt-0.5 block truncate text-caption-1 text-text-secondary">
            {t(ARTIFACT_KIND_LABELS[artifact.kind])} · {formatDate(artifact.createdAt)} ·{" "}
            {formatBytes(artifact.size)}
          </span>
        </button>
        <a
          data-testid="library-artifact-card-download"
          href={artifactContentUrl(artifact.id, true)}
          download={artifact.fileName}
          aria-label={`${t("Download")} ${artifact.title}`}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition hover:bg-fill-secondary hover:text-text-primary"
        >
          <Download className="size-3.5" />
        </a>
        <button
          type="button"
          data-testid="library-artifact-card-delete"
          aria-label={`${t("Delete")} ${artifact.title}`}
          disabled={deleting}
          onClick={onDelete}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition hover:bg-fill-secondary hover:text-text-destructive"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <FloatingMenu
        position={menu.menu?.position ?? null}
        onClose={menu.close}
        items={[
          { id: "preview", label: t("预览"), icon: Eye, testId: "library-artifact-menu-preview" },
          {
            id: "download",
            label: t("下载"),
            icon: Download,
            testId: "library-artifact-menu-download",
          },
          {
            id: "delete",
            label: t("删除"),
            icon: Trash2,
            danger: true,
            testId: "library-artifact-menu-delete",
          },
        ]}
        onSelect={(id) => {
          menu.close();
          if (id === "preview") onOpen();
          else if (id === "download") {
            triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
          } else if (id === "delete") onDelete();
        }}
      />
    </article>
  );
}

export function LibraryView({
  filter = "all",
  search,
  onSendPrompt,
  systemFiles,
  openArtifact = null,
  onOpenArtifactHandled,
}: {
  filter?: LibraryFilter;
  search?: string;
  onSendPrompt?: (prompt: string) => void;
  systemFiles?: SystemFilesWorkspaceProps;
  openArtifact?: ArtifactDto | null;
  onOpenArtifactHandled?: () => void;
}) {
  const { t } = useI18n();
  const [selecting, setSelecting] = useState(false);
  const [sortMode, setSortMode] = useState<LibrarySortMode>("newest");
  const [sortMenuPosition, setSortMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<ArtifactDto[] | null>(null);
  const {
    loading,
    busyId,
    busyBatch,
    preview,
    setPreview,
    selectedIds,
    toggleSelected,
    selectAllVisible,
    clearSelection,
    notice,
    visible,
    handleDelete,
    handleDeleteMany,
  } = useLibrary(filter, search);

  useEffect(() => {
    if (!openArtifact) return;
    setPreview(openArtifact);
    onOpenArtifactHandled?.();
  }, [onOpenArtifactHandled, openArtifact, setPreview]);

  const title = t(LIBRARY_SECTIONS[filter].title);
  const sortedVisible = useMemo(() => sortArtifacts(visible, sortMode), [visible, sortMode]);
  const selectedTargets = useMemo(
    () => sortedVisible.filter((artifact) => selectedIds.has(artifact.id)),
    [sortedVisible, selectedIds],
  );
  const allSelected = sortedVisible.length > 0 && selectedTargets.length === sortedVisible.length;

  if (filter === "system") {
    return (
      <div data-testid="library-view" className="relative min-h-full">
        <SystemFilesWorkspace {...systemFiles} />
      </div>
    );
  }

  return (
    <div data-testid="library-view" className="relative min-h-full">
      <div className="mx-auto w-full max-w-[1120px] px-6 pb-24 pt-10 sm:pt-11">
        <WorkspaceHeader
          title={title}
          actions={
            <>
              <button
                type="button"
                data-testid="library-select-toggle"
                aria-pressed={selecting}
                onClick={() => {
                  if (selecting) {
                    clearSelection();
                    setSelecting(false);
                  } else {
                    setSelecting(true);
                  }
                }}
                className={cn(
                  "inline-flex h-9 items-center rounded-full px-3.5 text-subheadline-medium transition-colors duration-150",
                  selecting
                    ? "bg-text-primary text-fill-primary"
                    : "bg-fill-secondary-elevated text-text-primary hover:bg-fill-secondary-elevated-hover",
                )}
              >
                {t("Select")}
              </button>
              <button
                type="button"
                data-testid="library-sort"
                aria-label={t("Sort")}
                title={t("Sort")}
                aria-haspopup="menu"
                aria-expanded={Boolean(sortMenuPosition)}
                onClick={(event) => {
                  const trigger = event.currentTarget;
                  setSortMenuPosition((current) =>
                    current ? null : menuPositionFromTrigger(trigger),
                  );
                }}
                className="inline-flex size-9 items-center justify-center rounded-full bg-fill-secondary-elevated text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
              >
                <ArrowUpDown className="size-4" />
              </button>
              <button
                type="button"
                data-testid="library-create-button"
                onClick={() => onSendPrompt?.(t(LIBRARY_SECTIONS[filter].prompt))}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent-action pl-2 pr-3.5 text-subheadline-medium text-white transition-colors duration-150 hover:bg-accent-hover"
              >
                <Plus className="size-5" />
                {t(LIBRARY_SECTIONS[filter].createLabel)}
              </button>
            </>
          }
        />

        <FloatingMenu
          position={sortMenuPosition}
          onClose={() => setSortMenuPosition(null)}
          testId="library-sort-menu"
          items={SORT_OPTIONS.map((option) => ({
            id: option.id,
            label: t(option.label),
            testId: `library-sort-${option.id}`,
          }))}
          onSelect={(id) => {
            const option = SORT_OPTIONS.find((item) => item.id === id);
            if (option) setSortMode(option.id);
            setSortMenuPosition(null);
          }}
        />

        {selecting ? (
          <SelectionToolbar
            testId="library-batch-bar"
            selectedCount={selectedTargets.length}
            selectedLabel={t("{count} selected", {
              count: selectedTargets.length,
            })}
            allSelected={allSelected}
            selectAllLabel={t("Select all")}
            deselectAllLabel={t("Deselect all")}
            deleteLabel={t("Delete selected")}
            busy={busyBatch}
            onSelectAll={selectAllVisible}
            onDeselectAll={clearSelection}
            onDelete={() => setDeleteTargets(selectedTargets)}
            className="sticky top-2 z-20 mt-4"
          />
        ) : null}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="library-notice" className="mt-4">
            {notice.text}
          </AlertBanner>
        ) : null}

        <section aria-label={t("Artifacts")} data-testid="library-artifact-list" className="mt-5">
          {loading ? (
            <Skeleton className="h-4 w-40" />
          ) : visible.length === 0 ? (
            <EmptyState
              testId="library-empty"
              className="py-16"
              title={
                search?.trim()
                  ? t("No Artifacts match this filter.")
                  : filter === "web"
                    ? t("No spaces yet")
                    : t("No Artifacts yet.")
              }
              description={
                search?.trim()
                  ? undefined
                  : t("Ask Muse to build a deliverable and publish it to the Library.")
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sortedVisible.map((artifact) => (
                <ArtifactGridCard
                  key={artifact.id}
                  artifact={artifact}
                  onOpen={() => {
                    if (!selecting) setPreview(artifact);
                  }}
                  onDelete={() => void handleDelete(artifact)}
                  deleting={busyId === artifact.id}
                  selecting={selecting}
                  selected={selectedIds.has(artifact.id)}
                  onToggleSelect={() => toggleSelected(artifact.id)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {preview ? (
        <ArtifactPreviewModal artifact={preview} onClose={() => setPreview(null)} />
      ) : null}

      <ConfirmDialog
        open={deleteTargets !== null}
        title={t("Delete {count} artifacts?", {
          count: deleteTargets?.length ?? 0,
        })}
        description={t(
          "This permanently deletes {count} artifacts. This action cannot be undone.",
          { count: deleteTargets?.length ?? 0 },
        )}
        confirmLabel={t("Delete selected")}
        cancelLabel={t("Cancel")}
        busy={busyBatch}
        testId="library-batch-delete-dialog"
        onCancel={() => {
          if (!busyBatch) setDeleteTargets(null);
        }}
        onConfirm={() => {
          const targets = deleteTargets;
          if (!targets) return;
          void handleDeleteMany(targets).then(() => {
            setDeleteTargets(null);
          });
        }}
      />
    </div>
  );
}
