import { Fragment } from "react";
import { DialogHeader } from "../ui/dialog-header";
import { Kbd } from "../ui/kbd";
import { ModalDialog } from "../ui/modal-dialog";
import { Separator } from "../ui/separator";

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
 * 448×646 live Muse keyboard shortcuts panel with grouped sections separated by
 * hairline dividers.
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
      className="items-start pt-8 sm:pt-8"
      panelClassName="flex max-h-[min(646px,92vh)] max-w-[448px] flex-col overflow-hidden p-0"
    >
      <header className="shrink-0 px-6 pb-2 pt-5">
        <DialogHeader
          title={title}
          closeLabel={closeLabel}
          onClose={onClose}
          closeTestId="shortcuts-close"
        />
      </header>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
        <div className="flex flex-col">
          {groups.map((group, index) => (
            <Fragment key={group.id}>
              {index > 0 ? <Separator className="my-4" /> : null}
              <section>
                <h3 className="mb-2 text-subheadline font-semibold! text-text-secondary">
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
                      <Kbd variant="plain" className="shrink-0 font-sans">
                        {row.keys}
                      </Kbd>
                    </div>
                  ))}
                </div>
              </section>
            </Fragment>
          ))}
        </div>
      </div>
    </ModalDialog>
  );
}
