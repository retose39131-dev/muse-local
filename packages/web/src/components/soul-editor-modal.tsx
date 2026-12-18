import { useCallback, useEffect, useState } from "react";
import { Check, Heart, Loader2, X } from "lucide-react";
import { ApiError, api } from "../lib/api";
import { translateError, useI18n, localeCode } from "../lib/i18n";

export function SoulEditorModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [markdown, setMarkdown] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.assistantSoul();
      setMarkdown(result.soulMarkdown);
      setUpdatedAt(result.updatedAt);
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiError
            ? translateError(error.message)
            : error instanceof Error
              ? translateError(error.message)
              : t("Unable to load SOUL"),
      });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const result = await api.updateAssistantSoul({ soulMarkdown: markdown });
      setMarkdown(result.soulMarkdown);
      setUpdatedAt(result.updatedAt);
      setNotice({ kind: "ok", text: t("SOUL saved. It will be injected into every reasoning step.") });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof ApiError
            ? translateError(error.message)
            : error instanceof Error
              ? translateError(error.message)
              : t("Something went wrong"),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("SOUL")}
      data-testid="soul-editor"
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/30 p-4 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="muse-modal-card flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-white/10 dark:bg-[#18181B]">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#E5E7EB] px-5 py-4 dark:border-white/10">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#FB7185] to-[#B91C1C] text-white shadow-sm">
            <Heart className="h-4 w-4 fill-current" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("SOUL.md")}
            </h2>
            <p className="text-[11.5px] text-[#6B7280] dark:text-zinc-400">
              {t("Persona, tone and boundaries injected into every reasoning step.")}
              {updatedAt ? ` · ${t("Updated")} ${new Date(updatedAt).toLocaleString(localeCode())}` : ""}
            </p>
          </div>
          <button
            type="button"
            data-testid="soul-editor-close"
            aria-label={t("Close")}
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280] hover:text-[#111827] dark:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-[#6B7280]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("Loading SOUL…")}
            </div>
          ) : (
            <>
              <textarea
                data-testid="soul-editor-textarea"
                value={markdown}
                disabled={saving}
                onChange={(event) => setMarkdown(event.target.value)}
                rows={18}
                placeholder={t("Write your assistant's persona, tone and boundaries in Markdown…")}
                className="muse-scrollbar w-full resize-y rounded-2xl border border-transparent bg-[#F3F4F6] p-4 font-mono text-[12.5px] leading-6 text-[#111827] outline-none focus:border-[var(--accent)] dark:bg-white/[0.05] dark:text-zinc-100"
              />
              {notice ? (
                <p
                  role={notice.kind === "error" ? "alert" : "status"}
                  data-testid="soul-editor-notice"
                  className={
                    notice.kind === "ok"
                      ? "mt-3 flex items-center gap-1.5 text-[12px] text-emerald-600"
                      : "mt-3 rounded-xl bg-red-50 px-3 py-2 text-[12px] text-red-700"
                  }
                >
                  {notice.kind === "ok" ? <Check className="h-3.5 w-3.5" /> : null}
                  {notice.text}
                </p>
              ) : null}
            </>
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[#E5E7EB] px-5 py-3 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full px-4 text-[12.5px] font-medium text-[#6B7280] hover:bg-[#F3F4F6] dark:hover:bg-white/10"
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            data-testid="soul-editor-save"
            disabled={saving || loading}
            onClick={() => void save()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 text-[12.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t("Save SOUL")}
          </button>
        </footer>
      </section>
    </div>
  );
}
