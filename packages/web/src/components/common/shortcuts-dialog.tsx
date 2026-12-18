import { X } from "lucide-react";
import { ModalDialog } from "../ui/modal-dialog";

export interface ShortcutRow {
  label: string;
  keys: string;
}

export interface ShortcutGroup {
  id: string;
  label: string;
  rows: ShortcutRow[];
}

export interface ShortcutsDialogProps {
  groups: ShortcutGroup[];
  title: string;
  closeLabel: string;
  onClose: () => void;
}

/**
 * 448×646 live Muse keyboard shortcuts panel with four grouped sections.
 */
export function ShortcutsDialog({
  groups,
  title,
  closeLabel,
  onClose,
}: ShortcutsDialogProps) {
  return (
    <ModalDialog
      title={title}
      size="shortcuts"
      onClose={onClose}
      testId="shortcuts-modal"
      overlayClassName="z-[70] items-start pt-8 sm:pt-8"
      panelClassName="flex max-h-[min(646px,92vh)] max-w-[448px] flex-col overflow-hidden p-0"
    >
      <header className="flex shrink-0 items-center gap-3 px-6 pb-2 pt-5">
        <h2 className="min-w-0 flex-1 text-title-3-emphasized text-text-primary">
          {title}
        </h2>
        <button
          type="button"
          data-testid="shortcuts-close"
          aria-label={closeLabel}
          onClick={onClose}
          className="inline-flex size-7 items-center justify-center rounded-full bg-fill-blur-thick text-text-secondary shadow-elevation-1 backdrop-blur-[36px] hover:text-text-primary"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
        {groups.map((group) => (
          <section key={group.id} className="mb-6 last:mb-0">
            <h3 className="mb-2 text-subheadline-medium text-text-secondary">
              {group.label}
            </h3>
            <div className="flex flex-col">
              {group.rows.map((row) => (
                <div
                  key={`${row.label}-${row.keys}`}
                  className="flex items-center justify-between gap-4 py-2"
                >
                  <span className="text-body-muse text-text-primary">
                    {row.label}
                  </span>
                  <span className="shrink-0 text-subheadline text-text-secondary">
                    {row.keys}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </ModalDialog>
  );
}
