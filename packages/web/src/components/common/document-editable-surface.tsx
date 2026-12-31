import {
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type RefObject,
} from "react";
import {
  buildHtmlPasteFragment,
  buildPlainTextFragment,
  getEditorRange,
  insertSanitizedFragment,
  isInsideCodeBlock,
  isInsideInlineBlock,
} from "../../lib/document-surface-selection";
import { htmlToMarkdown, markdownToHtml } from "../../lib/markdown-editor";

interface DocumentEditableSurfaceProps {
  initialHtml: string;
  readOnly?: boolean;
  contentRef: RefObject<HTMLDivElement | null>;
  onInput: (markdown: string) => void;
  onSelectionChange: () => void;
}

/**
 * Contenteditable visual Markdown surface for DocumentEditor. The initial HTML
 * is captured once per mount; callers remount it with a key to reset content.
 */
export function DocumentEditableSurface({
  initialHtml,
  readOnly,
  contentRef,
  onInput,
  onSelectionChange,
}: DocumentEditableSurfaceProps) {
  const initialRef = useRef(initialHtml);
  const insertTransferredData = (
    rawHtml: string,
    rawText: string,
  ): void => {
    const editor = contentRef.current;
    if (!editor) return;
    const selection =
      typeof window !== "undefined" ? window.getSelection() : null;
    const activeRange = getEditorRange(editor, selection);
    const inCodeBlock = activeRange
      ? isInsideCodeBlock(activeRange.startContainer, editor)
      : false;
    const inInlineBlock = activeRange
      ? isInsideInlineBlock(activeRange.startContainer, editor)
      : false;

    if (rawHtml.trim().length > 0) {
      const cleanMarkdown = htmlToMarkdown(rawHtml);
      const safeHtml =
        cleanMarkdown.length > 0 ? markdownToHtml(cleanMarkdown) : "";
      const { fragment, isBlockInsert } = buildHtmlPasteFragment(
        safeHtml,
        inInlineBlock || inCodeBlock,
      );
      insertSanitizedFragment(editor, fragment, isBlockInsert, selection);
    } else if (rawText.length > 0) {
      const { fragment, isBlockInsert } = buildPlainTextFragment(
        rawText,
        !inInlineBlock && !inCodeBlock,
        inCodeBlock,
      );
      insertSanitizedFragment(editor, fragment, isBlockInsert, selection);
    } else {
      return;
    }

    onInput(htmlToMarkdown(editor.innerHTML));
    onSelectionChange();
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (readOnly) return;
    insertTransferredData(
      event.clipboardData?.getData("text/html") ?? "",
      event.clipboardData?.getData("text/plain") ?? "",
    );
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (readOnly) return;
    insertTransferredData(
      event.dataTransfer?.getData("text/html") ?? "",
      event.dataTransfer?.getData("text/plain") ?? "",
    );
  };

  return (
    <div
      ref={contentRef}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-testid="document-editor-content"
      className="muse-doc-content min-h-[50vh] w-full outline-none"
      dangerouslySetInnerHTML={{ __html: initialRef.current }}
      onPaste={handlePaste}
      onDrop={handleDrop}
      onInput={() => {
        const editor = contentRef.current;
        if (!editor) return;
        onInput(htmlToMarkdown(editor.innerHTML));
      }}
      onMouseUp={onSelectionChange}
      onKeyUp={onSelectionChange}
    />
  );
}
