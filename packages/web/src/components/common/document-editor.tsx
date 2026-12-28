import { useEffect, useMemo, useRef, useState } from "react";
import { escapeHtml, htmlToMarkdown, markdownToHtml } from "../../lib/markdown-editor";
import {
  focusSourceOutlineHeading,
  focusVisualOutlineHeading,
  resolveActiveSourceOutlineHeadingId,
  resolveActiveVisualOutlineHeadingId,
} from "../../lib/document-outline-navigation";
import { computeDocumentStats } from "../../lib/document-stats";
import { extractMarkdownOutline, type MarkdownHeadingItem } from "../../lib/markdown-outline";
import { useDocumentSelectionQuote } from "../../hooks/use-document-selection-quote";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import { DocumentEditableSurface } from "./document-editable-surface";
import { DocumentEditorHeader } from "./document-editor-header";

interface DocumentEditorProps {
  documentKey: string;
  revision: number;
  title: string;
  description?: string | null;
  value: string;
  dirty: boolean;
  saving: boolean;
  readOnly?: boolean;
  canDelete?: boolean;
  error?: string | null;
  sideChatOpen?: boolean;
  onChange: (markdown: string) => void;
  onSave: () => void;
  onRevert: () => void;
  onDownload: () => void;
  onDelete: () => void;
  onBack: () => void;
  onToggleSideChat?: () => void;
  onDiscussSelection?: (selectedText: string) => void;
}

export function DocumentEditor({
  documentKey,
  revision,
  title,
  description,
  value,
  dirty,
  saving,
  readOnly = false,
  canDelete = true,
  error,
  sideChatOpen = false,
  onChange,
  onSave,
  onRevert,
  onDownload,
  onDelete,
  onBack,
  onToggleSideChat,
  onDiscussSelection,
}: DocumentEditorProps) {
  const { t, locale } = useI18n();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [outlinePosition, setOutlinePosition] = useState<{ x: number; y: number } | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [visualRevision, setVisualRevision] = useState(0);
  const [copied, setCopied] = useState(false);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const visualHtml = markdownToHtml(value);
  const outline = useMemo(() => extractMarkdownOutline(value), [value]);
  const stats = useMemo(() => computeDocumentStats(value), [value]);
  const resolvedActiveHeadingId = outline.some((heading) => heading.id === activeHeadingId)
    ? activeHeadingId
    : (outline[0]?.id ?? null);
  const { selectionQuote, refreshSelectionQuote, clearSelectionQuote } =
    useDocumentSelectionQuote({
      value,
      showSource,
      sourceRef,
      surfaceRef,
      onDiscussSelection,
    });

  const selectOutlineHeading = (heading: MarkdownHeadingItem) => {
    setOutlinePosition(null);
    clearSelectionQuote();
    setActiveHeadingId(heading.id);
    if (showSource) {
      if (sourceRef.current) focusSourceOutlineHeading(sourceRef.current, value, heading);
      return;
    }
    if (surfaceRef.current) focusVisualOutlineHeading(surfaceRef.current, outline, heading);
  };

  const toggleSource = () => {
    if (showSource) setVisualRevision((current) => current + 1);
    setOutlinePosition(null);
    clearSelectionQuote();
    setShowSource(!showSource);
  };

  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || saving) return;
      if (
        typeof document !== "undefined" &&
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSave, readOnly, saving]);

  useEffect(() => {
    const updateActiveHeading = () => {
      if (outline.length === 0) return setActiveHeadingId(null);
      const next = showSource
        ? sourceRef.current && resolveActiveSourceOutlineHeadingId(sourceRef.current, outline)
        : surfaceRef.current && resolveActiveVisualOutlineHeadingId(surfaceRef.current, outline);
      if (next) setActiveHeadingId(next);
    };
    updateActiveHeading();
    window.addEventListener("scroll", updateActiveHeading, true);
    window.addEventListener("resize", updateActiveHeading);
    return () => {
      window.removeEventListener("scroll", updateActiveHeading, true);
      window.removeEventListener("resize", updateActiveHeading);
    };
  }, [outline, showSource, visualRevision]);

  // Both Print and Download as PDF use the browser's print-to-PDF pipeline
  // over the prose-only @media print stylesheet, never the app chrome.
  const printDocument = () => {
    if (typeof window === "undefined") return;
    if (showSource) {
      setShowSource(false);
      setVisualRevision((current) => current + 1);
      window.setTimeout(() => window.print(), 0);
      return;
    }
    window.print();
  };

  const runCommand = (command: string, argument?: string) => {
    if (readOnly || showSource) return;
    const editor = surfaceRef.current;
    editor?.focus();
    const selectedText =
      typeof window !== "undefined" ? (window.getSelection()?.toString() ?? "") : "";
    if (typeof document.execCommand === "function") {
      if (command === "inlineCode") {
        document.execCommand("insertHTML", false, `<code>${escapeHtml(selectedText)}</code>`);
      } else if (command === "insertCodeBlock") {
        document.execCommand("insertHTML", false, `<pre><code>${escapeHtml(selectedText)}</code></pre>`);
      } else {
        document.execCommand(command, false, argument);
      }
    }
    if (editor) onChange(htmlToMarkdown(editor.innerHTML));
    clearSelectionQuote();
  };

  const handleMenuSelect = (id: string) => {
    setMenuPosition(null);
    if (id === "source") return toggleSource();
    if (id === "copy") {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(value).catch(() => undefined);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      return;
    }
    if (id === "save") return onSave();
    if (id === "revert") return onRevert();
    if (id === "download") return onDownload();
    if (id === "delete") return onDelete();
    if (id === "pdf" || id === "print") printDocument();
  };

  return (
    <div
      data-testid="document-editor"
      data-print-document
      className="flex min-h-full w-full flex-col bg-bg-primary text-text-primary"
    >
      <DocumentEditorHeader
        title={title}
        dirty={dirty}
        saving={saving}
        readOnly={readOnly}
        canDelete={canDelete}
        sideChatOpen={sideChatOpen}
        showSource={showSource}
        copied={copied}
        stats={stats}
        outline={outline}
        activeHeadingId={resolvedActiveHeadingId}
        outlinePosition={outlinePosition}
        menuPosition={menuPosition}
        selectionQuote={selectionQuote}
        onBack={onBack}
        onToggleSideChat={onToggleSideChat}
        onCommand={runCommand}
        onOutlinePositionChange={setOutlinePosition}
        onMenuPositionChange={setMenuPosition}
        onSave={onSave}
        onSelectOutlineHeading={selectOutlineHeading}
        onMenuSelect={handleMenuSelect}
        onDiscussSelection={onDiscussSelection}
        onClearSelectionQuote={clearSelectionQuote}
      />

      {error ? (
        <AlertBanner tone="error" className="mx-auto mt-4 w-full max-w-[720px]">
          {error}
        </AlertBanner>
      ) : null}

      <div
        data-testid="document-column"
        data-print-column
        className="mx-auto flex w-full max-w-[768px] flex-1 flex-col gap-8 px-6 pb-24 pt-10"
      >
        {description ? (
          <aside
            data-testid="document-about"
            data-print-hidden
            className="border-l-[3px] border-fill-divider pl-4 text-[16px] italic leading-6 text-text-primary"
          >
            <span className="font-semibold">
              {t("About this file")}
              {locale === "zh-CN" ? "。" : "."} {description}
            </span>
          </aside>
        ) : null}
        {showSource ? (
          <div className="flex flex-col gap-2">
            <p className="text-footnote-medium text-text-secondary">{t("Source code")}</p>
            <Textarea
              ref={sourceRef}
              data-testid="document-source"
              aria-label={t("Source code")}
              value={value}
              readOnly={readOnly}
              spellCheck={false}
              onChange={(event) => onChange(event.target.value)}
              onSelect={refreshSelectionQuote}
              onKeyUp={refreshSelectionQuote}
              onMouseUp={refreshSelectionQuote}
              className="muse-doc-source min-h-[60vh] font-mono text-[13px] leading-6"
            />
          </div>
        ) : (
          <DocumentEditableSurface
            key={`${documentKey}-${revision}-${visualRevision}`}
            initialHtml={visualHtml}
            readOnly={readOnly}
            contentRef={surfaceRef}
            onInput={onChange}
            onSelectionChange={refreshSelectionQuote}
          />
        )}
      </div>
    </div>
  );
}
