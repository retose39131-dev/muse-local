import { useRef, useState, type RefObject } from "react";
import { ArrowLeft, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Save, X } from "lucide-react";
import { htmlToMarkdown, markdownToHtml } from "../../lib/markdown-editor";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { Textarea } from "../ui/textarea";
import { EditorToolbar } from "./editor-toolbar";

function EditableSurface({
  initialHtml,
  readOnly,
  contentRef,
  onInput,
}: {
  initialHtml: string;
  readOnly?: boolean;
  contentRef: RefObject<HTMLDivElement | null>;
  onInput: (markdown: string) => void;
}) {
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
    />
  );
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
}: DocumentEditorProps) {
  const { t } = useI18n();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [visualRevision, setVisualRevision] = useState(0);
  const [copied, setCopied] = useState(false);
  const visualHtml = markdownToHtml(value);

  const toggleSource = () => {
    if (showSource) setVisualRevision((revision) => revision + 1);
    setShowSource(!showSource);
  };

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
    if (typeof document.execCommand === "function") {
      document.execCommand(command, false, argument);
    }
    if (editor) onChange(htmlToMarkdown(editor.innerHTML));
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
      label: t("下载"),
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
      label: t("保存"),
      icon: Save,
      testId: "document-menu-save",
      separatorBefore: true,
    },
    {
      id: "revert",
      label: t("还原"),
      testId: "document-menu-revert",
      disabled: !dirty,
    },
    {
      id: "delete",
      label: t("删除"),
      danger: true,
      disabled: !canDelete,
      testId: "document-menu-delete",
      separatorBefore: true,
    },
  ];

  const statusLabel = saving ? t("正在保存…") : dirty ? t("未保存") : t("已保存");

  const headerButton =
    "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-text-primary transition-colors duration-150 hover:bg-fill-secondary";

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
          <button
            type="button"
            data-testid="document-back"
            aria-label={t("返回系统文件")}
            title={t("返回系统文件")}
            onClick={onBack}
            className={headerButton}
          >
            <ArrowLeft className="size-[21px]" strokeWidth={1.7} />
          </button>
          <button
            type="button"
            data-testid="document-toggle-side-chat"
            aria-label={t("打开并排聊天")}
            title={t("打开并排聊天")}
            aria-pressed={sideChatOpen}
            onClick={() => onToggleSideChat?.()}
            className={headerButton}
          >
            {sideChatOpen ? (
              <PanelLeftClose className="size-[21px]" strokeWidth={1.7} />
            ) : (
              <PanelLeftOpen className="size-[21px]" strokeWidth={1.7} />
            )}
          </button>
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
          boldLabel={t("粗体")}
          italicLabel={t("斜体")}
          ulLabel={t("无序列表")}
          olLabel={t("有序列表")}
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
          <button
            type="button"
            data-testid="document-save-button"
            aria-label={t("保存")}
            title={`${t("保存")} (⌘S)`}
            disabled={saving || readOnly}
            onClick={onSave}
            className={headerButton}
          >
            <Save className="size-[18px]" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            ref={moreButtonRef}
            data-testid="document-more-menu"
            aria-label={t("更多操作")}
            onClick={() => {
              const rect = moreButtonRef.current?.getBoundingClientRect();
              if (!rect) return;
              setMenuPosition({ x: rect.right - 224, y: rect.bottom + 6 });
            }}
            className={headerButton}
          >
            <MoreHorizontal className="size-[21px]" strokeWidth={1.8} />
          </button>
          <button
            type="button"
            data-testid="document-close"
            aria-label={t("关闭")}
            onClick={onBack}
            className={headerButton}
          >
            <X className="size-[21px]" strokeWidth={1.8} />
          </button>
        </div>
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

      {error ? (
        <AlertBanner tone="error" className="mx-auto mt-4 w-full max-w-[720px]">
          {error}
        </AlertBanner>
      ) : null}

      <div
        data-testid="document-column"
        data-print-column
        className="mx-auto flex w-full max-w-[768px] flex-1 flex-col gap-8 px-6 pb-24 pt-10 sm:grid sm:grid-cols-1"
      >
        {description ? (
          <aside
            data-testid="document-about"
            data-print-hidden
            className="border-l-[3px] border-fill-divider pl-4 text-[16px] italic leading-6 text-text-primary"
          >
            <span className="font-semibold">
              {t("关于此文件")}。 {description}
            </span>
          </aside>
        ) : null}
        {showSource ? (
          <div className="flex flex-col gap-2">
            <p className="text-footnote-medium text-text-secondary">{t("Source code")}</p>
            <Textarea
              data-testid="document-source"
              aria-label={t("Source code")}
              value={value}
              readOnly={readOnly}
              spellCheck={false}
              onChange={(event) => onChange(event.target.value)}
              className="muse-doc-source min-h-[60vh] font-mono text-[13px] leading-6"
            />
          </div>
        ) : (
          <EditableSurface
            key={`${documentKey}-${revision}-${visualRevision}`}
            initialHtml={visualHtml}
            readOnly={readOnly}
            contentRef={surfaceRef}
            onInput={onChange}
          />
        )}
      </div>
    </div>
  );
}
