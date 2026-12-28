import { useRef } from "react";
import {
  ArrowLeft,
  ListTree,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Quote,
  Save,
  X,
} from "lucide-react";
import type { SelectionQuote } from "../../hooks/use-document-selection-quote";
import type { DocumentStats } from "../../lib/document-stats";
import { useI18n } from "../../lib/i18n";
import type { MarkdownHeadingItem } from "../../lib/markdown-outline";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  FLOATING_MENU_WIDTH,
  FloatingMenu,
  type FloatingMenuItem,
} from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import {
  DOCUMENT_OUTLINE_POPOVER_WIDTH,
  DocumentOutlinePopover,
} from "./document-outline-popover";
import { EditorToolbar } from "./editor-toolbar";


export interface DocumentEditorHeaderProps {
  title: string;
  dirty: boolean;
  saving: boolean;
  readOnly: boolean;
  canDelete: boolean;
  sideChatOpen: boolean;
  showSource: boolean;
  copied: boolean;
  stats: DocumentStats;
  outline: MarkdownHeadingItem[];
  activeHeadingId: string | null;
  outlinePosition: { x: number; y: number } | null;
  menuPosition: { x: number; y: number } | null;
  selectionQuote: SelectionQuote | null;
  onBack: () => void;
  onToggleSideChat?: () => void;
  onCommand: (command: string, argument?: string) => void;
  onOutlinePositionChange: (
    position: { x: number; y: number } | null,
  ) => void;
  onMenuPositionChange: (position: { x: number; y: number } | null) => void;
  onSave: () => void;
  onSelectOutlineHeading: (heading: MarkdownHeadingItem) => void;
  onMenuSelect: (id: string) => void;
  onDiscussSelection?: (selectedText: string) => void;
  onClearSelectionQuote: () => void;
}

export function DocumentEditorHeader({
  title,
  dirty,
  saving,
  readOnly,
  canDelete,
  sideChatOpen,
  showSource,
  copied,
  stats,
  outline,
  activeHeadingId,
  outlinePosition,
  menuPosition,
  selectionQuote,
  onBack,
  onToggleSideChat,
  onCommand,
  onOutlinePositionChange,
  onMenuPositionChange,
  onSave,
  onSelectOutlineHeading,
  onMenuSelect,
  onDiscussSelection,
  onClearSelectionQuote,
}: DocumentEditorHeaderProps) {
  const { t } = useI18n();
  const outlineButtonRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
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
  const menuItems: FloatingMenuItem[] = [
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

  const toggleOutline = () => {
    if (outlinePosition) {
      onOutlinePositionChange(null);
      return;
    }
    onMenuPositionChange(null);
    const rect = outlineButtonRef.current?.getBoundingClientRect();
    if (rect) {
      onOutlinePositionChange({
        x: Math.max(8, rect.right - DOCUMENT_OUTLINE_POPOVER_WIDTH),
        y: rect.bottom + 6,
      });
    }
  };

  const toggleMoreMenu = () => {
    onOutlinePositionChange(null);
    const rect = moreButtonRef.current?.getBoundingClientRect();
    if (rect) {
      onMenuPositionChange({
        x: Math.max(8, rect.right - FLOATING_MENU_WIDTH),
        y: rect.bottom + 6,
      });
    }
  };

  return (
    <>
      <header
        data-testid="document-editor-header"
        data-print-hidden
        className="sticky top-0 z-20 grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-fill-divider bg-bg-primary px-2.5"
      >
        <div className="flex min-w-0 items-center gap-1">
          <IconButton
            icon={ArrowLeft}
            label={t("Back to system files")}
            size={36}
            testId="document-back"
            onClick={onBack}
          />
          <IconButton
            icon={sideChatOpen ? PanelLeftClose : PanelLeftOpen}
            label={t("Open side chat")}
            size={36}
            testId="document-toggle-side-chat"
            aria-pressed={sideChatOpen}
            onClick={() => onToggleSideChat?.()}
          />
          <h1
            data-testid="document-title"
            className="min-w-0 max-w-72 truncate text-body-emphasized text-text-primary"
          >
            {title}
          </h1>
        </div>
        <EditorToolbar
          onCommand={onCommand}
          disabled={readOnly || showSource}
          boldLabel={t("Bold")}
          italicLabel={t("Italic")}
          ulLabel={t("Bulleted list")}
          olLabel={t("Numbered list")}
          quoteLabel={t("Blockquote")}
          codeLabel={t("Inline code")}
          codeBlockLabel={t("Code block")}
          hrLabel={t("Horizontal rule")}
          className="justify-self-center"
        />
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
            aria-expanded={outlinePosition !== null}
            aria-pressed={outlinePosition !== null}
            onClick={toggleOutline}
          />
          <IconButton
            icon={Save}
            label={t("Save")}
            title={`${t("Save")} (⌘S)`}
            size={36}
            testId="document-save-button"
            disabled={saving || readOnly}
            onClick={onSave}
          />
          <IconButton
            ref={moreButtonRef}
            icon={MoreHorizontal}
            label={t("More actions")}
            size={36}
            testId="document-more-menu"
            onClick={toggleMoreMenu}
          />
          <IconButton
            icon={X}
            label={t("Close")}
            size={36}
            testId="document-close"
            onClick={onBack}
          />
        </div>
      </header>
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
