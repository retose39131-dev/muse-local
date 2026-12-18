import { useState } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { Select } from "../ui/select";
import {
  ArrowUpDown,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import {
  ARTIFACT_KINDS,
  type ArtifactDto,
  type ArtifactKind,
} from "@muse/shared";
import { useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { useLibrary } from "../../hooks/use-library";
import type { LibraryFilter } from "../../hooks/use-library";
import { triggerDownload } from "../../lib/download";
import { useI18n, localeCode } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { useContextMenu } from "../../hooks/use-context-menu";
import {
  ARTIFACT_KIND_LABELS,
  ArtifactPreviewModal,
} from "../artifact-preview";
import { Button } from "../ui/button";
import { FloatingMenu } from "../ui/floating-menu";
import { Input } from "../ui/input";
import { SystemFilesWorkspace } from "./system-files-workspace";
import { WorkspaceHeader } from "../common/workspace-header";

export type { LibraryFilter };

const FILTER_TITLES: Record<LibraryFilter, string> = {
  all: "Spaces",
  web: "Spaces",
  documents: "Documents",
  images: "Images",
  videos: "Videos",
  podcasts: "Podcasts",
  system: "System files",
};

function formatBytes(size: number | null): string {
  if (size === null) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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
}: {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
  selecting: boolean;
}) {
  const { t } = useI18n();
  const snippet = useArtifactSnippet(artifact);
  const menu = useContextMenu();

  return (
    <article
      data-testid="library-artifact-card"
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      onContextMenu={(event) => menu.openAt(event)}
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-[20px] border bg-fill-primary shadow-elevation-1 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-elevation-2",
        selecting ? "border-text-primary ring-2 ring-text-primary/20" : "border-fill-divider",
      )}
    >
      <button
        type="button"
        data-testid="library-artifact-card-open"
        onClick={onOpen}
        className="block w-full text-left"
      >
        <div
          className={cn(
            "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden",
            artifact.kind === "markdown" && "bg-fill-secondary",
            artifact.kind === "code" && "bg-fill-inverted",
            artifact.kind === "image" && "bg-fill-secondary",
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
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9A7B4F]">
                {artifact.title.slice(0, 40)}
              </p>
              <p className="mt-2 line-clamp-4 font-serif text-[19px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#1F2937]">
                {snippet?.replace(/^#+\s*/gm, "").trim() || artifact.title}
              </p>
            </div>
          ) : artifact.kind === "code" ? (
            <pre className="muse-scrollbar size-full overflow-hidden whitespace-pre-wrap p-4 font-mono text-[9.5px] leading-4 text-emerald-200/90">
              {snippet || artifact.fileName}
            </pre>
          ) : artifact.kind === "csv" ? (
            <div className="size-full p-4">
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 9 }).map((_, index) => (
                  <span
                    key={index}
                    className="h-4 rounded bg-emerald-200/60"
                    style={{ opacity: 0.45 + (index % 3) * 0.18 }}
                  />
                ))}
              </div>
              <p className="mt-3 line-clamp-2 font-mono text-[10px] text-emerald-800">
                {snippet || artifact.title}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-[var(--text-tertiary)]">
              <FileText className="size-9" strokeWidth={1.4} />
              <span className="text-[10.5px] uppercase tracking-[0.14em]">
                {artifact.kind}
              </span>
            </div>
          )}
        </div>
      </button>
      <div className="flex items-center gap-2.5 p-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-12 bg-fill-secondary text-text-secondary">
          {artifact.kind === "image" ? (
            <ImageIcon className="size-4" />
          ) : (
            <FileText className="size-4" />
          )}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate text-footnote-medium text-text-primary">
            {artifact.title}
          </span>
          <span className="mt-0.5 block truncate text-caption-1 text-text-secondary">
            {t("Artifact")} · {formatDate(artifact.createdAt)} · {formatBytes(artifact.size)}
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
          { id: "download", label: t("下载"), icon: Download, testId: "library-artifact-menu-download" },
          { id: "delete", label: t("删除"), icon: Trash2, danger: true, testId: "library-artifact-menu-delete" },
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
  onSendPrompt,
}: {
  filter?: LibraryFilter;
  onSendPrompt?: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const [selecting, setSelecting] = useState(false);
  const [sortAsc, setSortAsc] = useState(true);
  const {
    kindFilter,
    setKindFilter,
    search,
    setSearch,
    loading,
    busyId,
    preview,
    setPreview,
    notice,
    load,
    visible,
    handleDelete,
  } = useLibrary(filter);

  const title = t(FILTER_TITLES[filter]);
  const sortedVisible = [...visible].sort((a, b) =>
    sortAsc
      ? a.title.localeCompare(b.title)
      : b.title.localeCompare(a.title),
  );

  if (filter === "system") {
    return (
      <div data-testid="library-view" className="relative min-h-full">
        <SystemFilesWorkspace />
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
                aria-pressed={selecting}
                onClick={() => setSelecting((value) => !value)}
                className="inline-flex h-9 items-center rounded-full bg-fill-secondary-elevated px-3.5 text-subheadline-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
              >
                {t("Select")}
              </button>
              <button
                type="button"
                data-testid="library-sort"
                aria-label={t("Sort")}
                title={t("Sort")}
                onClick={() => setSortAsc((value) => !value)}
                className="inline-flex size-9 items-center justify-center rounded-full bg-fill-secondary-elevated text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
              >
                <ArrowUpDown className="size-4" />
              </button>
              <button
                type="button"
                data-testid="library-refresh"
                aria-label={t("Refresh Artifacts")}
                title={t("Refresh Artifacts")}
                onClick={() => void load()}
                className="inline-flex size-9 items-center justify-center rounded-full bg-fill-secondary-elevated text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover"
              >
                <RefreshCw className="size-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendPrompt?.(
                    t("Create a new {title} in my Library.", {
                      title: title.toLowerCase(),
                    }),
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent-action)] pl-2 pr-3.5 text-subheadline-medium text-white transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--accent-action)_88%,black)]"
              >
                <Plus className="size-5" />
                {t("Create {title}", { title: title.toLowerCase() })}
              </button>
            </>
          }
        />

        {notice ? (
          <AlertBanner tone={notice.kind} testId="library-notice" className="mt-4">
            {notice.text}
          </AlertBanner>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <label className="relative block min-w-[220px] flex-1">
            <span className="sr-only">{t("Search Artifacts")}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary" />
            <Input
              data-testid="library-search"
              variant="search"
              aria-label={t("Search Artifacts")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search Artifacts by title or file name…")}
              className="h-9"
            />
          </label>
          <label className="block">
            <span className="sr-only">{t("Filter Artifacts by file type")}</span>
            <Select
              data-testid="library-kind-filter"
              aria-label={t("Filter Artifacts by file type")}
              value={kindFilter}
              onChange={(event) =>
                setKindFilter(event.target.value as "" | ArtifactKind)
              }
              className="h-9 rounded-full bg-fill-secondary-elevated px-3.5 text-footnote text-text-primary"
            >
              <option value="">{t("All file types")}</option>
              {ARTIFACT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(ARTIFACT_KIND_LABELS[kind])}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <section
          aria-label={t("Artifacts")}
          data-testid="library-artifact-list"
          className="mt-5"
        >
          {loading ? (
            <Skeleton className="h-4 w-40" />
          ) : visible.length === 0 ? (
            <EmptyState
              testId="library-empty"
              className="py-16"
              title={
                search.trim() || kindFilter
                  ? t("No Artifacts match this filter.")
                  : filter === "web"
                    ? t("No spaces yet")
                    : t("No Artifacts yet.")
              }
              description={
                search.trim() || kindFilter
                  ? undefined
                  : t(
                      "Ask Muse to build a deliverable and publish it to the Library.",
                    )
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sortedVisible.map((artifact) => (
                <ArtifactGridCard
                  key={artifact.id}
                  artifact={artifact}
                  onOpen={() => setPreview(artifact)}
                  onDelete={() => void handleDelete(artifact)}
                  deleting={busyId === artifact.id}
                  selecting={selecting}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {preview ? (
        <ArtifactPreviewModal artifact={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}
