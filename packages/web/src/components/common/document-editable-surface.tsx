import {
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type RefObject,
} from "react";
import { htmlToMarkdown, markdownToHtml } from "../../lib/markdown-editor";

interface DocumentEditableSurfaceProps {
  initialHtml: string;
  readOnly?: boolean;
  contentRef: RefObject<HTMLDivElement | null>;
  onInput: (markdown: string) => void;
  onSelectionChange: () => void;
}

const INLINE_BLOCK_TAGS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
]);

function isMeaningfulBlock(node: Node): boolean {
  if ((node.textContent ?? "").length > 0) return true;
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  return Boolean((node as HTMLElement).querySelector("img,br,hr"));
}

function isInsideInlineBlock(node: Node, root: HTMLElement): boolean {
  let current: Node | null =
    node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode;
  while (current && current !== root) {
    if (
      current.nodeType === Node.ELEMENT_NODE &&
      INLINE_BLOCK_TAGS.has((current as HTMLElement).tagName.toLowerCase())
    ) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}

function isInsideCodeBlock(node: Node, root: HTMLElement): boolean {
  let current: Node | null =
    node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode;
  while (current && current !== root) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      const tag = (current as HTMLElement).tagName.toLowerCase();
      if (tag === "pre" || tag === "code") return true;
    }
    current = current.parentNode;
  }
  return false;
}

function findTopLevelBlock(node: Node, root: HTMLElement): ChildNode | null {
  if (node === root || !root.contains(node)) return null;
  let current: Node | null = node;
  while (current && current.parentNode !== root) {
    current = current.parentNode;
  }
  return current && current.parentNode === root ? (current as ChildNode) : null;
}

function getEditorRange(
  editor: HTMLDivElement,
  selection: Selection | null,
): Range | null {
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (
    !editor.contains(range.startContainer) ||
    !editor.contains(range.endContainer)
  ) {
    return null;
  }
  return range;
}

function buildHtmlPasteFragment(
  safeHtml: string,
  unwrapSingleParagraph: boolean,
): { fragment: DocumentFragment; isBlockInsert: boolean } {
  const fragment = document.createDocumentFragment();
  if (!safeHtml) return { fragment, isBlockInsert: false };
  if (typeof DOMParser === "undefined") {
    appendLines(fragment, htmlToMarkdown(safeHtml));
    return { fragment, isBlockInsert: false };
  }
  const body = new DOMParser().parseFromString(safeHtml, "text/html").body;
  const meaningfulChildren = [...body.childNodes].filter(
    (node) => !(node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === ""),
  );
  const onlyChild = meaningfulChildren.length === 1 ? meaningfulChildren[0] : null;
  if (
    unwrapSingleParagraph &&
    onlyChild &&
    onlyChild.nodeType === Node.ELEMENT_NODE &&
    (onlyChild as HTMLElement).tagName.toLowerCase() === "p"
  ) {
    for (const child of [...onlyChild.childNodes]) {
      fragment.appendChild(document.importNode(child, true));
    }
    return { fragment, isBlockInsert: false };
  }
  for (const child of [...body.childNodes]) {
    fragment.appendChild(document.importNode(child, true));
  }
  return { fragment, isBlockInsert: true };
}

function appendLines(target: Node, text: string): void {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) target.appendChild(document.createElement("br"));
    target.appendChild(document.createTextNode(lines[i] ?? ""));
  }
}

function buildPlainTextFragment(
  text: string,
  wrapParagraphs: boolean,
  preserveCodeNewlines = false,
): { fragment: DocumentFragment; isBlockInsert: boolean } {
  const fragment = document.createDocumentFragment();
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (preserveCodeNewlines) {
    fragment.appendChild(document.createTextNode(normalized));
    return { fragment, isBlockInsert: false };
  }
  if (!wrapParagraphs) {
    appendLines(fragment, normalized);
    return { fragment, isBlockInsert: false };
  }
  for (const paragraphText of normalized.split(/\n{2,}/)) {
    const paragraph = document.createElement("p");
    appendLines(paragraph, paragraphText);
    fragment.appendChild(paragraph);
  }
  return { fragment, isBlockInsert: true };
}

function insertSanitizedFragment(
  editor: HTMLDivElement,
  fragment: DocumentFragment,
  isBlockInsert: boolean,
  selection: Selection | null,
): void {
  const range = getEditorRange(editor, selection);
  const lastInserted = fragment.lastChild;
  if (!range) {
    if (fragment.hasChildNodes()) editor.appendChild(fragment);
  } else {
    range.deleteContents();
    if (fragment.hasChildNodes()) {
      const topBlock = isBlockInsert
        ? findTopLevelBlock(range.startContainer, editor)
        : null;
      if (topBlock && topBlock.nodeType === Node.ELEMENT_NODE) {
        const blockElement = topBlock as HTMLElement;
        const afterRange = document.createRange();
        afterRange.setStart(range.startContainer, range.startOffset);
        afterRange.setEnd(blockElement, blockElement.childNodes.length);
        const afterContent = afterRange.extractContents();
        const referenceNode = blockElement.nextSibling;
        editor.insertBefore(fragment, referenceNode);
        if (isMeaningfulBlock(afterContent)) {
          const trailingBlock = blockElement.cloneNode(false) as HTMLElement;
          trailingBlock.appendChild(afterContent);
          editor.insertBefore(trailingBlock, referenceNode);
        }
        if (!isMeaningfulBlock(blockElement)) {
          blockElement.remove();
        }
      } else {
        range.insertNode(fragment);
      }
    }
  }
  if (lastInserted && editor.contains(lastInserted) && selection) {
    const nextRange = document.createRange();
    nextRange.setStartAfter(lastInserted);
    nextRange.collapse(true);
    selection.removeAllRanges();
    selection.addRange(nextRange);
  }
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
