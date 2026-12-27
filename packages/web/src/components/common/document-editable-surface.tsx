import { useRef, type RefObject } from "react";
import { htmlToMarkdown } from "../../lib/markdown-editor";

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
