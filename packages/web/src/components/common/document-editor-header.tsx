import { useRef } from "react";
import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { SelectionQuote } from "../../hooks/use-document-selection-quote";
import type { DocumentStats } from "../../lib/document-stats";
import { useI18n } from "../../lib/i18n";
import type { MarkdownHeadingItem } from "../../lib/markdown-outline";
import { FLOATING_MENU_WIDTH } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import {
  buildDocumentEditorMenuItems,
  DocumentEditorActions,
  DocumentEditorOverlays,
} from "./document-editor-actions";
import { DOCUMENT_OUTLINE_POPOVER_WIDTH } from "./document-outline-popover";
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
  const menuItems = buildDocumentEditorMenuItems({
    showSource,
    copied,
    dirty,
    canDelete,
    t,
  });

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
        <DocumentEditorActions
          dirty={dirty}
          saving={saving}
          readOnly={readOnly}
          stats={stats}
          outlineOpen={outlinePosition !== null}
          outlineButtonRef={outlineButtonRef}
          moreButtonRef={moreButtonRef}
          onToggleOutline={toggleOutline}
          onSave={onSave}
          onToggleMoreMenu={toggleMoreMenu}
          onBack={onBack}
        />
      </header>
      <DocumentEditorOverlays
        outline={outline}
        activeHeadingId={activeHeadingId}
        outlinePosition={outlinePosition}
        outlineButtonRef={outlineButtonRef}
        menuPosition={menuPosition}
        menuItems={menuItems}
        selectionQuote={selectionQuote}
        onOutlinePositionChange={onOutlinePositionChange}
        onMenuPositionChange={onMenuPositionChange}
        onSelectOutlineHeading={onSelectOutlineHeading}
        onMenuSelect={onMenuSelect}
        onDiscussSelection={onDiscussSelection}
        onClearSelectionQuote={onClearSelectionQuote}
      />
    </>
  );
}
