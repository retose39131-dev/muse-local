import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { escapeHtml, htmlToMarkdown, markdownToHtml } from "../../lib/markdown-editor";
import {
  focusSourceOutlineHeading,
  focusVisualOutlineHeading,
} from "../../lib/document-outline-navigation";
import { extractMarkdownOutline, type MarkdownHeadingItem } from "../../lib/markdown-outline";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { Textarea } from "../ui/textarea";
import { DocumentEditableSurface } from "./document-editable-surface";
import { DocumentOutlinePopover } from "./document-outline-popover";
import { EditorToolbar } from "./editor-toolbar";

interface SelectionQuote {
  text: string;
  top: number;
  left: number;
}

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
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const outlineButtonRef = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [outlinePosition, setOutlinePosition] = useState<{ x: number; y: number } | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [visualRevision, setVisualRevision] = useState(0);
  const [copied, setCopied] = useState(false);
  const [selectionQuote, setSelectionQuote] = useState<SelectionQuote | null>(null);
  const visualHtml = markdownToHtml(value);
  const outline = useMemo(() => extractMarkdownOutline(value), [value]);

  const selectOutlineHeading = (heading: MarkdownHeadingItem) => {
    setOutlinePosition(null);
    setSelectionQuote(null);
    if (showSource) {
      const source = sourceRef.current;
      if (source) focusSourceOutlineHeading(source, value, heading);
      return;
    }
    const surface = surfaceRef.current;
    if (surface) focusVisualOutlineHeading(surface, outline, heading);
  };

  const toggleOutline = () => {
    if (outlinePosition) {
      setOutlinePosition(null);
      return;
    }
    setMenuPosition(null);
    const rect = outlineButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setOutlinePosition({ x: Math.max(8, rect.right - 300), y: rect.bottom + 6 });
  };

  const toggleSource = () => {
    if (showSource) setVisualRevision((revision) => revision + 1);
    setSelectionQuote(null);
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
        left: Math.max(
          8,
          Math.min(rect.left, (window.innerWidth || 0) - 240),
        ),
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
    const top = rangeRect.height > 0 || rangeRect.top > 0 ? rangeRect.top - 44 : editorRect.top - 44;
    const left = rangeRect.left > 0 || rangeRect.width > 0 ? rangeRect.left : editorRect.left;
    setSelectionQuote({
      text,
      top: Math.max(8, top),
      left: Math.max(8, Math.min(left, (window.innerWidth || 0) - 240)),
    });
  }, [onDiscussSelection, showSource, value]);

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

  // Both Print and Download as PDF use the browser's print-to-PDF pipeline
  // over the prose-only @media print stylesheet, never the app chrome.
  const printDocument = () => {
    if (typeof window === "undefined") return;
    if (showSource) {
      setShowSource(false);
      setVisualRevision((revision) => revision + 1);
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
      typeof window !== "undefined"
        ? (window.getSelection()?.toString() ?? "")
        : "";
    if (command === "inlineCode") {
      if (typeof document.execCommand === "function") {
        document.execCommand(
          "insertHTML",
          false,
          `<code>${escapeHtml(selectedText)}</code>`,
        );
      }
    } else if (command === "insertCodeBlock") {
      if (typeof document.execCommand === "function") {
        document.execCommand(
          "insertHTML",
          false,
          `<pre><code>${escapeHtml(selectedText)}</code></pre>`,
        );
      }
    } else if (typeof document.execCommand === "function") {
      document.execCommand(command, false, argument);
    }
    if (editor) onChange(htmlToMarkdown(editor.innerHTML));
    setSelectionQuote(null);
  };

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
    {
      id: "download",
      label: t("Download"),
      testId: "document-menu-download",
    },
    {
      id: "pdf",
      label: t("Download as PDF"),
      testId: "document-menu-pdf",
    },
    {
      id: "print",
      label: t("Print"),
      testId: "document-menu-print",
    },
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

  const statusLabel = saving ? t("Saving…") : dirty ? t("Unsaved") : t("Saved");

  return (
    <div
      data-testid="document-editor"
      data-print-document
      className="flex min-h-full w-full flex-col bg-bg-primary text-text-primary"
    >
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
          onCommand={runCommand}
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
            onClick={() => {
              const rect = moreButtonRef.current?.getBoundingClientRect();
              if (!rect) return;
              setMenuPosition({ x: rect.right - 224, y: rect.bottom + 6 });
            }}
          />
          <IconButton
            icon={X}
            label={t("Close")}
            size={36}
            testId="document-close"
            onClick={onBack}
          />
        </div>
        <DocumentOutlinePopover
          position={outlinePosition}
          headings={outline}
          title={t("Document outline")}
          emptyTitle={t("No headings in this document")}
          emptyDescription={t("Add # headings to jump between sections.")}
          onSelectHeading={selectOutlineHeading}
          onClose={() => setOutlinePosition(null)}
        />
        <FloatingMenu
          position={menuPosition}
          items={menuItems}
          onClose={() => setMenuPosition(null)}
          onSelect={(id) => {
            setMenuPosition(null);
            if (id === "source") toggleSource();
            else if (id === "copy") {
              if (typeof navigator !== "undefined" && navigator.clipboard) {
                void navigator.clipboard.writeText(value).catch(() => undefined);
              }
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            } else if (id === "save") onSave();
            else if (id === "revert") onRevert();
            else if (id === "download") onDownload();
            else if (id === "delete") onDelete();
            else if (id === "pdf" || id === "print") printDocument();
          }}
        />
      </header>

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
              setSelectionQuote(null);
              onDiscussSelection(text);
            }}
          >
            <Quote data-icon="inline-start" />
            {t("Discuss selection with Muse")}
          </Button>
        </div>
      ) : null}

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
