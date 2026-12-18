import { useRef } from "react";
import { Check, PanelLeft, Save, X } from "lucide-react";
import { useSoulEditor } from "../hooks/use-soul-editor";
import { useI18n, localeCode } from "../lib/i18n";
import { AlertBanner } from "./ui/alert-banner";
import { EditorToolbar } from "./common/editor-toolbar";
import { Spinner } from "./ui/spinner";

/**
 * Full-pane SOUL.md editor matching the live 60px document header and 720px
 * reading column while keeping the plain Markdown textarea used by the hook.
 */
export function SoulEditorModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const editor = useSoulEditor();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const wrapSelection = (command: string, argument?: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = editor.markdown.slice(start, end);
    let next = editor.markdown;
    if (command === "bold") {
      next = `${editor.markdown.slice(0, start)}**${selected || "文本"}**${editor.markdown.slice(end)}`;
    } else if (command === "italic") {
      next = `${editor.markdown.slice(0, start)}*${selected || "文本"}*${editor.markdown.slice(end)}`;
    } else if (command === "formatBlock" && argument) {
      const prefix = argument === "h1" ? "# " : argument === "h2" ? "## " : "### ";
      next = `${editor.markdown.slice(0, start)}${prefix}${selected || "标题"}${editor.markdown.slice(end)}`;
    } else if (command === "insertUnorderedList") {
      next = `${editor.markdown.slice(0, start)}- ${selected || "列表项"}${editor.markdown.slice(end)}`;
    } else if (command === "insertOrderedList") {
      next = `${editor.markdown.slice(0, start)}1. ${selected || "列表项"}${editor.markdown.slice(end)}`;
    }
    editor.setMarkdown(next);
    window.setTimeout(() => {
      el.focus();
    }, 0);
  };

  const headerButton =
    "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-text-primary transition-colors duration-150 hover:bg-fill-secondary disabled:opacity-40";

  return (
    <div
      data-testid="soul-editor"
      className="fixed inset-0 z-[80] flex flex-col bg-bg-primary text-text-primary"
    >
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-fill-divider bg-bg-primary px-2.5">
        <button
          type="button"
          data-testid="soul-editor-close"
          aria-label={t("Close")}
          onClick={onClose}
          className={headerButton}
        >
          <PanelLeft className="size-[21px]" strokeWidth={1.7} />
        </button>
        <h1 className="min-w-0 max-w-72 truncate text-body-emphasized text-text-primary">
          {t("SOUL.md")}
        </h1>
        <div className="mx-auto hidden sm:block">
          <EditorToolbar
            testIdPrefix="soul-editor-toolbar"
            onCommand={wrapSelection}
            disabled={editor.saving}
            boldLabel={t("粗体")}
            italicLabel={t("斜体")}
            ulLabel={t("无序列表")}
            olLabel={t("有序列表")}
          />
        </div>
        <div className="ml-auto flex items-center gap-1">
          {editor.updatedAt ? (
            <span className="hidden text-caption-1 text-text-secondary lg:inline">
              {t("Updated")} {new Date(editor.updatedAt).toLocaleString(localeCode())}
            </span>
          ) : null}
          <button
            type="button"
            data-testid="soul-editor-save"
            aria-label={t("Save SOUL")}
            disabled={editor.saving || editor.loading}
            onClick={() => void editor.save()}
            className={headerButton}
          >
            {editor.saving ? (
              <Spinner className="size-[18px]" />
            ) : (
              <Check className="size-[18px]" />
            )}
          </button>
          <button
            type="button"
            aria-label={t("Close")}
            onClick={onClose}
            className={headerButton}
          >
            <X className="size-[21px]" strokeWidth={1.7} />
          </button>
        </div>
      </header>

      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-6 pb-24 pt-10">
          <aside className="border-l-[3px] border-fill-divider pl-4 text-[16px] italic leading-6 text-text-primary">
            <span className="font-semibold">
              {t("关于此文件")}。{" "}
              {t(
                "Persona, tone and boundaries injected into every reasoning step.",
              )}
            </span>
          </aside>
          {editor.loading ? (
            <div className="flex items-center gap-2 py-10 text-footnote text-text-secondary">
              <Spinner />
              {t("Loading SOUL…")}
            </div>
          ) : (
            <>
              <textarea
                ref={textareaRef}
                data-testid="soul-editor-textarea"
                value={editor.markdown}
                disabled={editor.saving}
                onChange={(event) => editor.setMarkdown(event.target.value)}
                rows={20}
                placeholder={t(
                  "Write your assistant's persona, tone and boundaries in Markdown…",
                )}
                className="muse-doc-content muse-scrollbar min-h-[50vh] w-full resize-none border-0 bg-transparent p-0 font-sans text-[16px] leading-[26px] text-text-primary outline-none placeholder:text-text-tertiary disabled:opacity-60"
              />
              {editor.notice ? (
                <AlertBanner
                  tone={editor.notice.kind}
                  testId="soul-editor-notice"
                >
                  {editor.notice.text}
                </AlertBanner>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
