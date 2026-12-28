import { useEffect, useMemo, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { AlertBanner } from "../ui/alert-banner";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { EmptyState } from "../ui/empty-state";
import { SelectionToolbar } from "../ui/selection-toolbar";
import { Skeleton } from "../ui/skeleton";
import { useArtifactHtml, useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { useLibrary, type LibraryFilter } from "../../hooks/use-library";
import { useI18n } from "../../lib/i18n";
import { ArtifactPreviewModal } from "../artifact-preview";
import { SystemFilesWorkspace, type SystemFilesWorkspaceProps } from "./system-files-workspace";
import { WorkspaceHeader } from "../common/workspace-header";
import { ArtifactGridCard, type ArtifactGridCardProps } from "../library/artifact-grid-card";
import { LibraryToolbar, sortArtifacts, type LibrarySortMode } from "../library/library-toolbar";

export type { LibraryFilter };

const CREATE_SPACE_LIBRARY_PROMPT =
  "Create a new Space in my Library and call create_space directly to publish it under Spaces.";

const LIBRARY_SECTIONS: Record<
  LibraryFilter,
  { title: string; createLabel: string; prompt: string }
> = {
  all: { title: "All artifacts", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
  web: { title: "Spaces", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
  documents: {
    title: "Documents",
    createLabel: "Create document",
    prompt:
      "Create a new Document in my Library and call create_document directly to publish a Markdown document under Documents.",
  },
  images: {
    title: "Images",
    createLabel: "Create image",
    prompt: "Create a new image in my Library and publish it under Images.",
  },
  videos: {
    title: "Videos",
    createLabel: "Create video",
    prompt: "Create a new video in my Library and publish it under Videos.",
  },
  podcasts: {
    title: "Podcasts",
    createLabel: "Create podcast",
    prompt: "Create a new podcast in my Library and publish it under Podcasts.",
  },
  system: { title: "System files", createLabel: "Create space", prompt: CREATE_SPACE_LIBRARY_PROMPT },
};

function LibraryArtifactItem(props: Omit<ArtifactGridCardProps, "snippet" | "htmlPreview">) {
  const snippet = useArtifactSnippet(props.artifact);
  const htmlPreview = useArtifactHtml(props.artifact);
  return <ArtifactGridCard {...props} snippet={snippet} htmlPreview={htmlPreview} />;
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

  const section = LIBRARY_SECTIONS[filter];
  const sortedVisible = useMemo(
    () => sortArtifacts(visible, sortMode),
    [visible, sortMode],
  );
  const selectedTargets = useMemo(
    () => sortedVisible.filter((artifact) => selectedIds.has(artifact.id)),
    [sortedVisible, selectedIds],
  );
  const allSelected =
    sortedVisible.length > 0 && selectedTargets.length === sortedVisible.length;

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
          title={t(section.title)}
          actions={
            <LibraryToolbar
              selecting={selecting}
              onToggleSelect={() => {
                if (selecting) {
                  clearSelection();
                  setSelecting(false);
                } else {
                  setSelecting(true);
                }
              }}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
              createLabel={t(section.createLabel)}
              onCreate={() => onSendPrompt?.(t(section.prompt))}
            />
          }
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
                <LibraryArtifactItem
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
