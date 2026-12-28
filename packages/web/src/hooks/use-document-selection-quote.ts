import { useCallback, useEffect, useState, type RefObject } from "react";

export interface SelectionQuote {
  text: string;
  top: number;
  left: number;
}

export interface UseDocumentSelectionQuoteOptions {
  value: string;
  showSource: boolean;
  sourceRef: RefObject<HTMLTextAreaElement | null>;
  surfaceRef: RefObject<HTMLDivElement | null>;
  onDiscussSelection?: (selectedText: string) => void;
}

/**
 * Tracks the current source/visual text selection and computes floating
 * "Discuss selection" button coordinates. Listeners are owned by this hook.
 */
export function useDocumentSelectionQuote({
  value,
  showSource,
  sourceRef,
  surfaceRef,
  onDiscussSelection,
}: UseDocumentSelectionQuoteOptions) {
  const [selectionQuote, setSelectionQuote] = useState<SelectionQuote | null>(
    null,
  );
  const clearSelectionQuote = useCallback(() => setSelectionQuote(null), []);

  const refreshSelectionQuote = useCallback(() => {
    if (!onDiscussSelection) {
      setSelectionQuote(null);
      return;
    }
    if (showSource) {
      const source = sourceRef.current;
      const start = source?.selectionStart ?? 0;
      const end = source?.selectionEnd ?? 0;
      const text = end > start ? value.slice(start, end).trim() : "";
      if (!source || !text) {
        setSelectionQuote(null);
        return;
      }
      const rect = source.getBoundingClientRect();
      setSelectionQuote({
        text,
        top: Math.max(8, rect.top - 44),
        left: Math.max(8, Math.min(rect.left, (window.innerWidth || 0) - 240)),
      });
      return;
    }
    const editor = surfaceRef.current;
    const selection =
      typeof window !== "undefined" ? window.getSelection() : null;
    if (
      !editor ||
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount === 0
    ) {
      setSelectionQuote(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) {
      setSelectionQuote(null);
      return;
    }
    const text = selection.toString().trim();
    if (!text) {
      setSelectionQuote(null);
      return;
    }
    const rangeRect = range.getBoundingClientRect();
    const editorRect = editor.getBoundingClientRect();
    const top =
      rangeRect.height > 0 || rangeRect.top > 0
        ? rangeRect.top - 44
        : editorRect.top - 44;
    const left =
      rangeRect.left > 0 || rangeRect.width > 0
        ? rangeRect.left
        : editorRect.left;
    setSelectionQuote({
      text,
      top: Math.max(8, top),
      left: Math.max(8, Math.min(left, (window.innerWidth || 0) - 240)),
    });
  }, [onDiscussSelection, showSource, sourceRef, surfaceRef, value]);

  useEffect(() => {
    if (!onDiscussSelection) {
      setSelectionQuote(null);
      return;
    }
    const handleSelectionChange = () => refreshSelectionQuote();
    document.addEventListener("selectionchange", handleSelectionChange);
    window.addEventListener("mouseup", handleSelectionChange);
    window.addEventListener("keyup", handleSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", handleSelectionChange);
      window.removeEventListener("mouseup", handleSelectionChange);
      window.removeEventListener("keyup", handleSelectionChange);
    };
  }, [onDiscussSelection, refreshSelectionQuote]);

  return { selectionQuote, refreshSelectionQuote, clearSelectionQuote };
}
