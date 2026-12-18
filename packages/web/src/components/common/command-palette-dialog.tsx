import type { ComponentType, KeyboardEvent, RefObject } from "react";
import { Search, X } from "lucide-react";
import { ModalDialog } from "../ui/modal-dialog";

export interface CommandPaletteItem {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  action: () => void;
  timeLabel?: string;
}

export interface CommandPaletteGroup {
  id: string;
  label?: string;
  items: CommandPaletteItem[];
}

export interface CommandPaletteDialogProps {
  open: boolean;
  title: string;
  placeholder: string;
  closeLabel: string;
  query: string;
  onQueryChange: (value: string) => void;
  onClose: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  groups: CommandPaletteGroup[];
  emptyText: string;
  error?: string | null;
}

/**
 * 512px-wide quick search dialog: 64px input header, 48px rows with 36px
 * circular icons, 13/18 secondary group labels and frosted Muse surface.
 */
export function CommandPaletteDialog({
  open,
  title,
  placeholder,
  closeLabel,
  query,
  onQueryChange,
  onClose,
  onKeyDown,
  inputRef,
  groups,
  emptyText,
  error,
}: CommandPaletteDialogProps) {
  if (!open) return null;
  const total = groups.reduce((count, group) => count + group.items.length, 0);
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onClose}
      testId="command-palette"
      overlayClassName="z-[70] items-start px-4 pt-4 sm:pt-[178px]"
      panelClassName="max-w-[512px] overflow-hidden p-0"
    >
      <div className="flex h-16 items-center gap-1 px-4 pt-4">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-text-secondary">
          <Search className="size-4" />
        </span>
        <input
          ref={inputRef}
          data-testid="command-palette-input"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent px-1 text-[17px] leading-[22px] text-text-primary outline-none placeholder:text-text-tertiary"
        />
        {query ? (
          <button
            type="button"
            aria-label={closeLabel}
            onClick={() => onQueryChange("")}
            className="inline-flex size-7 items-center justify-center rounded-full bg-fill-secondary text-text-secondary hover:text-text-primary"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="muse-scrollbar max-h-[56vh] overflow-y-auto px-3 pb-3 pt-1">
        {error ? (
          <p className="px-3 py-2 text-footnote text-text-destructive">{error}</p>
        ) : total === 0 ? (
          <p className="px-3 py-6 text-center text-footnote text-text-secondary">
            {emptyText}
          </p>
        ) : (
          groups.map((group) => (
            <section key={group.id} className="mb-1 last:mb-0">
              {group.label ? (
                <h3 className="px-2 pb-1 pt-2 text-footnote-medium text-text-secondary">
                  {group.label}
                </h3>
              ) : null}
              <div className="flex flex-col">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid="command-palette-result"
                      data-kind={item.kind}
                      onClick={item.action}
                      className="flex min-h-12 w-full items-center gap-3 rounded-12 p-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary"
                    >
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-fill-secondary text-text-primary">
                        <Icon className="size-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-subheadline-medium text-text-primary">
                          {item.title}
                        </span>
                        <span className="block truncate text-footnote text-text-secondary">
                          {item.subtitle}
                        </span>
                      </span>
                      {item.timeLabel ? (
                        <span className="shrink-0 text-footnote text-text-secondary">
                          · {item.timeLabel}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </ModalDialog>
  );
}
