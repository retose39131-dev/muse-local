import type { RefObject } from "react";
import { ListTree, MoreHorizontal, Quote, Save, X } from "lucide-react";
import type { SelectionQuote } from "../../hooks/use-document-selection-quote";
import type { DocumentStats } from "../../lib/document-stats";
import { useI18n, type Translate } from "../../lib/i18n";
import type { MarkdownHeadingItem } from "../../lib/markdown-outline";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { DocumentOutlinePopover } from "./document-outline-popover";

export interface BuildDocumentEditorMenuItemsOptions {
  showSource: boolean;
  copied: boolean;
  dirty: boolean;
  canDelete: boolean;
  t: Translate;
}

export function buildDocumentEditorMenuItems({
  showSource,
  copied,
  dirty,
  canDelete,
  t,
}: BuildDocumentEditorMenuItemsOptions): FloatingMenuItem[] {
  return [
    {
      id: "source",
      label: showSource ? t("Hide source") : t("View source"),
      testId: "document-menu-source",
    },
    {
      id: "copy",
      label: copied ? t("Copied") : t("Copy"),
      testId: "document-menu-copy",
      separatorBefore: true,
    },
    { id: "download", label: t("Download"), testId: "document-menu-download" },
    { id: "pdf", label: t("Download as PDF"), testId: "document-menu-pdf" },
    { id: "print", label: t("Print"), testId: "document-menu-print" },
    {
      id: "save",
      label: t("Save"),
      icon: Save,
      testId: "document-menu-save",
      separatorBefore: true,
    },
    {
      id: "revert",
      label: t("Revert"),
      testId: "document-menu-revert",
      disabled: !dirty,
    },
    {
      id: "delete",
      label: t("Delete"),
      danger: true,
      disabled: !canDelete,
      testId: "document-menu-delete",
      separatorBefore: true,
    },
  ];
}

export interface DocumentEditorActionsProps {
  dirty: boolean;
  saving: boolean;
  readOnly: boolean;
  stats: DocumentStats;
  outlineOpen: boolean;
  outlineButtonRef: RefObject<HTMLButtonElement | null>;
  moreButtonRef: RefObject<HTMLButtonElement | null>;
  onToggleOutline: () => void;
  onSave: () => void;
  onToggleMoreMenu: () => void;
  onBack: () => void;
}

/** Right-hand action bar rendered inside the DocumentEditor header grid. */
export function DocumentEditorActions({
  dirty,
  saving,
  readOnly,
  stats,
  outlineOpen,
  outlineButtonRef,
  moreButtonRef,
  onToggleOutline,
  onSave,
  onToggleMoreMenu,
  onBack,
}: DocumentEditorActionsProps) {
  const { t } = useI18n();
  const statusLabel = saving
    ? t("Saving…")
    : dirty
      ? t("Unsaved")
      : t("Saved");
  const wordStats = t(
    "{words} words · {characters} chars · {minutes} min read",
    {
      words: stats.words,
      characters: stats.characters,
      minutes: stats.readingMinutes,
    },
  );

  return (
    <div className="flex shrink-0 items-center justify-end gap-1">
      <span
        data-testid="document-word-stats"
        title={wordStats}
        className="hidden text-caption-1 text-text-tertiary md:inline"
      >
        {wordStats}
      </span>
      <span
        data-testid="document-save-status"
        className={cn(
          "hidden text-caption-1 sm:inline",
          dirty ? "text-text-warning" : "text-text-secondary",
        )}
      >
        {statusLabel}
      </span>
      <IconButton
        ref={outlineButtonRef}
        icon={ListTree}
        label={t("Document outline")}
        size={36}
        testId="document-toggle-outline"
        aria-expanded={outlineOpen}
        aria-pressed={outlineOpen}
        onClick={onToggleOutline}
      />
      <IconButton
        icon={Save}
        label={t("Save")}
        title={`${t("Save")} (⌘S)`}
        size={36}
        testId="document-save-button"
        aria-busy={saving}
        disabled={saving || readOnly}
        onClick={onSave}
      />
      <IconButton
        ref={moreButtonRef}
        icon={MoreHorizontal}
        label={t("More actions")}
        size={36}
        testId="document-more-menu"
        onClick={onToggleMoreMenu}
      />
      <IconButton
        icon={X}
        label={t("Close")}
        size={36}
        testId="document-close"
        onClick={onBack}
      />
    </div>
  );
}

export interface DocumentEditorOverlaysProps {
  outline: MarkdownHeadingItem[];
  activeHeadingId: string | null;
  outlinePosition: { x: number; y: number } | null;
  outlineButtonRef: RefObject<HTMLButtonElement | null>;
  menuPosition: { x: number; y: number } | null;
  menuItems: FloatingMenuItem[];
  selectionQuote: SelectionQuote | null;
  onOutlinePositionChange: (
    position: { x: number; y: number } | null,
  ) => void;
  onMenuPositionChange: (position: { x: number; y: number } | null) => void;
  onSelectOutlineHeading: (heading: MarkdownHeadingItem) => void;
  onMenuSelect: (id: string) => void;
  onDiscussSelection?: (selectedText: string) => void;
  onClearSelectionQuote: () => void;
}

/** Portal overlays and selection discuss button rendered outside the sticky header. */
export function DocumentEditorOverlays({
  outline,
  activeHeadingId,
  outlinePosition,
  outlineButtonRef,
  menuPosition,
  menuItems,
  selectionQuote,
  onOutlinePositionChange,
  onMenuPositionChange,
  onSelectOutlineHeading,
  onMenuSelect,
  onDiscussSelection,
  onClearSelectionQuote,
}: DocumentEditorOverlaysProps) {
  const { t } = useI18n();

  return (
    <>
      <DocumentOutlinePopover
        position={outlinePosition}
        triggerRef={outlineButtonRef}
        headings={outline}
        activeHeadingId={activeHeadingId}
        title={t("Document outline")}
        emptyTitle={t("No headings in this document")}
        emptyDescription={t("Add # headings to jump between sections.")}
        onSelectHeading={onSelectOutlineHeading}
        onClose={() => onOutlinePositionChange(null)}
      />
      <FloatingMenu
        position={menuPosition}
        items={menuItems}
        onClose={() => onMenuPositionChange(null)}
        onSelect={onMenuSelect}
      />
      {selectionQuote && onDiscussSelection ? (
        <div
          data-print-hidden
          className="fixed z-30"
          style={{ top: selectionQuote.top, left: selectionQuote.left }}
        >
          <Button
            type="button"
            data-testid="document-selection-discuss"
            variant="secondary"
            size="sm"
            className="shadow-elevation-2"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const text = selectionQuote.text;
              onClearSelectionQuote();
              onDiscussSelection(text);
            }}
          >
            <Quote data-icon="inline-start" />
            {t("Discuss selection with Muse")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
