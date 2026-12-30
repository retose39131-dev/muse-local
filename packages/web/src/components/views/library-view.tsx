import { useCallback, useEffect, useMemo, useState } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { AlertBanner } from "../ui/alert-banner";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { EmptyState } from "../ui/empty-state";
import { useLibrary, type LibraryFilter } from "../../hooks/use-library";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useI18n } from "../../lib/i18n";
import { ArtifactPreviewModal } from "../artifact-preview";
import { SystemFilesWorkspace, type SystemFilesWorkspaceProps } from "./system-files-workspace";
import { WorkspaceHeader } from "../common/workspace-header";
import { ArtifactDocumentStage } from "../library/artifact-document-stage";
import { LibraryArtifactCollection } from "../library/library-artifact-collection";
import { LibrarySkeletonGrid } from "../library/library-skeleton-grid";
import {
  emptyIconForFilter, LIBRARY_SECTIONS, LibrarySelectionHeader, LibraryToolbar,
  sortArtifacts, type LibrarySortMode, type LibraryViewMode,
} from "../library/library-toolbar";

export type { LibraryFilter };

export interface LibraryViewProps {
  filter?: LibraryFilter;
  search?: string;
  sideChatOpen?: boolean;
  onSendPrompt?: (prompt: string) => void;
  onOpenSpace?: (artifact: ArtifactDto) => void;
  onStartCreateSpace?: () => void;
  onIterateSpace?: (artifact: ArtifactDto) => void;
  onRenameSpace?: (artifactId: string, title: string) => Promise<ArtifactDto | null>;
  onChangeSpaceIcon?: (artifactId: string, icon: SpaceIconId) => Promise<ArtifactDto | null>;
  onTogglePinSpace?: (artifact: ArtifactDto) => Promise<ArtifactDto | null>;
  onDocumentOpenChange?: (open: boolean) => void;
  systemFiles?: SystemFilesWorkspaceProps;
  openArtifact?: ArtifactDto | null;
  onOpenArtifactHandled?: () => void;
}

export function LibraryView({
  filter = "web", search, sideChatOpen = false, onSendPrompt, onOpenSpace,
  onStartCreateSpace, onIterateSpace, onRenameSpace, onChangeSpaceIcon,
  onTogglePinSpace, onDocumentOpenChange, systemFiles, openArtifact = null,
  onOpenArtifactHandled,
}: LibraryViewProps) {
  const { t } = useI18n();
  const [selecting, setSelecting] = useState(false);
  const [sortMode, setSortMode] = useState<LibrarySortMode>("last-opened");
  const [viewMode, setViewMode] = useState<LibraryViewMode>("grid");
  const [deleteTargets, setDeleteTargets] = useState<ArtifactDto[] | null>(null);
  const [editingDocument, setEditingDocument] = useState<ArtifactDto | null>(null);
  const {
    loading, busyId, busyBatch, preview, setPreview,
    selectedIds, toggleSelected, selectAllVisible, clearSelection,
    notice, visible, upsertArtifact, handleRename, handleDelete, handleDeleteMany,
  } = useLibrary(filter, search);

  useEffect(() => {
    setSelecting(false);
    setEditingDocument(null);
    clearSelection();
  }, [clearSelection, filter]);

  const wrapSpaceMutation = <A extends unknown[]>(
    fn?: (...args: A) => Promise<ArtifactDto | null>,
  ) =>
    fn
      ? async (...args: A) => {
          const updated = await fn(...args);
          if (updated) upsertArtifact(updated);
          return updated;
        }
      : undefined;

  const openEntry = useCallback(
    (artifact: ArtifactDto) => {
      if (isHtmlArtifact(artifact) && onOpenSpace) { onOpenSpace(artifact); return; }
      if (artifact.kind === "markdown") { setPreview(null); setEditingDocument(artifact); return; }
      setPreview(artifact);
    },
    [onOpenSpace, setPreview],
  );

  useEffect(() => {
    if (!openArtifact) return;
    openEntry(openArtifact);
    onOpenArtifactHandled?.();
  }, [onOpenArtifactHandled, openArtifact, openEntry]);

  const section = LIBRARY_SECTIONS[filter];
  const sortedVisible = useMemo(() => sortArtifacts(visible, sortMode), [visible, sortMode]);
  const selectedTargets = useMemo(
    () => sortedVisible.filter((artifact) => selectedIds.has(artifact.id)),
    [sortedVisible, selectedIds],
  );
  const allSelected = sortedVisible.length > 0 && selectedTargets.length === sortedVisible.length;

  if (filter === "system") {
    return (<div data-testid="library-view" className="relative min-h-full"><SystemFilesWorkspace {...systemFiles} /></div>);
  }

  if (editingDocument) {
    return (
      <div data-testid="library-view" className="relative min-h-full">
        <ArtifactDocumentStage
          key={editingDocument.id}
          artifact={editingDocument}
          onBack={() => setEditingDocument(null)}
          onArtifactUpdated={(updated) => { upsertArtifact(updated); setEditingDocument(updated); }}
          onDeleteArtifact={handleDelete} deleteError={notice?.kind === "error" ? notice.text : null}
          onDocumentOpenChange={onDocumentOpenChange}
        />
      </div>
    );
  }

  return (
    <div data-testid="library-view" className="relative min-h-full">
      <div className="mx-auto w-full max-w-[1160px] px-8 pb-24 pt-[42px] lg:px-16">
        {selecting ? (
          <LibrarySelectionHeader
            selectedCount={selectedTargets.length}
            allSelected={allSelected}
            busy={busyBatch}
            onSelectAll={selectAllVisible}
            onDeselectAll={clearSelection}
            onDelete={() => setDeleteTargets(selectedTargets)}
            onExit={() => { clearSelection(); setSelecting(false); }}
          />
        ) : (
          <WorkspaceHeader
            title={t(section.title)}
            actions={
              <LibraryToolbar
                selecting={selecting}
                onToggleSelect={() => setSelecting(true)}
                sortMode={sortMode}
                onSortModeChange={setSortMode}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                createLabel={t(section.createLabel)}
                onCreate={() => {
                  if ((filter === "web" || filter === "all") && onStartCreateSpace) onStartCreateSpace();
                  else onSendPrompt?.(t(section.prompt));
                }}
              />
            }
          />
        )}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="library-notice" className="mt-4">{notice.text}</AlertBanner>
        ) : null}

        <section aria-label={t("Artifacts")} data-testid="library-artifact-list" className="mt-8">
          {loading ? (
            <LibrarySkeletonGrid />
          ) : visible.length === 0 ? (
            <EmptyState
              testId="library-empty"
              className="min-h-[55vh] justify-center py-12"
              icon={emptyIconForFilter(filter)}
              title={search?.trim() ? t("No Artifacts match this filter.") : t(section.emptyTitle)}
            />
          ) : (
            <LibraryArtifactCollection
              artifacts={sortedVisible}
              viewMode={viewMode}
              sideChatOpen={sideChatOpen}
              busyId={busyId}
              selecting={selecting}
              selectedIds={selectedIds}
              onOpenArtifact={openEntry}
              onPreviewArtifact={setPreview}
              onIterateSpace={onIterateSpace}
              onToggleSelect={toggleSelected}
              onDeleteArtifact={(artifact) => void handleDelete(artifact)}
              onRenameSpace={(artifactId, title) => {
                const hit = sortedVisible.find((i) => i.id === artifactId);
                return hit && isHtmlArtifact(hit) && onRenameSpace ? wrapSpaceMutation(onRenameSpace)!(artifactId, title) : handleRename(artifactId, title);
              }}
              onChangeSpaceIcon={wrapSpaceMutation(onChangeSpaceIcon)}
              onTogglePinSpace={wrapSpaceMutation(onTogglePinSpace)}
            />
          )}
        </section>
      </div>

      {preview ? (
        <ArtifactPreviewModal
          artifact={preview}
          onClose={() => setPreview(null)}
          onEditDocument={(artifact) => { setPreview(null); setEditingDocument(artifact); }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTargets !== null}
        title={t("Delete {count} artifacts?", { count: deleteTargets?.length ?? 0 })}
        description={t("This permanently deletes {count} artifacts. This action cannot be undone.", {
          count: deleteTargets?.length ?? 0,
        })}
        confirmLabel={t("Delete selected")}
        cancelLabel={t("Cancel")}
        busy={busyBatch}
        testId="library-batch-delete-dialog"
        onCancel={() => { if (!busyBatch) setDeleteTargets(null); }}
        onConfirm={() => {
          const targets = deleteTargets;
          if (!targets) return;
          void handleDeleteMany(targets).then(() => { setDeleteTargets(null); setSelecting(false); });
        }}
      />
    </div>
  );
}
