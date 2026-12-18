import { Keyboard, X } from "lucide-react";
import { useI18n } from "../lib/i18n";

const SHORTCUTS: Array<[string, string]> = [
  ["⌘K / Ctrl+K", "Global search"],
  ["⌘, / Ctrl+,", "Open Settings"],
  ["⌘/ / Ctrl+/", "Keyboard shortcuts"],
  ["⌘J", "Jump back to Main Chat"],
  ["Shift+Esc", "Focus message composer"],
  ["Esc", "Stop streaming or close a dialog"],
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Keyboard shortcuts")}
      data-testid="shortcuts-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="muse-modal-card w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#18181B]">
        <div className="flex items-center gap-2">
          <Keyboard className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-zinc-100">
            {t("Keyboard shortcuts")}
          </h2>
          <button
            type="button"
            data-testid="shortcuts-close"
            aria-label={t("Close")}
            onClick={onClose}
            className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280] hover:text-[#111827] dark:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 divide-y divide-[#E5E7EB] dark:divide-white/10">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={keys} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[13px] text-[#374151] dark:text-zinc-300">
                {t(label)}
              </span>
              <kbd className="rounded-lg bg-[#F3F4F6] px-2 py-1 font-mono text-[11px] text-[#4B5563] dark:bg-white/[0.07] dark:text-zinc-300">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
