import { useEffect, type ComponentType, type KeyboardEvent, type RefObject } from "react";
import {
  Brain,
  CheckSquare,
  Clock,
  FileText,
  Lightbulb,
  MessageSquare,
  Newspaper,
  Search,
  X,
} from "lucide-react";
import { IconButton } from "../ui/icon-button";
import { ModalDialog } from "../ui/modal-dialog";
import { cn } from "../../lib/utils";

const DEFAULT_KIND_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  thread: MessageSquare,
  artifact: FileText,
  goal: CheckSquare,
  feed: Newspaper,
  idea: Lightbulb,
  system_file: FileText,
  memory: Brain,
  routine: Clock,
};

export interface CommandPaletteItem {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  icon?: ComponentType<{ className?: string }>;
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
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
}

/**
 * 512px-wide quick search dialog: 64px input header, 48px rows with plain 20px
 * icons inside a 32px slot, 13/18 secondary group labels and frosted Muse surface.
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
  activeIndex = 0,
  onActiveIndexChange,
}: CommandPaletteDialogProps) {
  const total = groups.reduce((count, group) => count + group.items.length, 0);

  useEffect(() => {
    if (!open) return;
    const active = document.querySelector<HTMLElement>(
      '[data-testid="command-palette-result"][data-active="true"]',
    );
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  if (!open) return null;
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onClose}
      testId="command-palette"
      className="items-start px-4 pt-4 sm:pt-[178px]"
      panelClassName="max-w-[512px] overflow-hidden p-0"
    >
      <div className="flex h-16 items-center gap-1 px-4 pt-4">
        <span
          aria-hidden="true"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-text-secondary"
        >
          <Search className="size-4" />
        </span>
        <input
          ref={inputRef}
          data-testid="command-palette-input"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-listbox"
          aria-activedescendant={total > 0 ? `command-palette-option-${activeIndex}` : undefined}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent px-1 text-body-status text-text-primary outline-none placeholder:text-text-tertiary"
        />
        {query ? (
          <IconButton
            icon={X}
            label={closeLabel}
            size={28}
            variant="filled"
            testId="command-palette-clear"
            onClick={() => onQueryChange("")}
          />
        ) : null}
      </div>
      <div
        id="command-palette-listbox"
        role="listbox"
        className="muse-scrollbar max-h-[56vh] overflow-y-auto px-3 pb-3 pt-1"
      >
        {error ? (
          <p className="px-3 py-2 text-footnote text-text-destructive">{error}</p>
        ) : total === 0 ? (
          <p
            data-testid="command-palette-empty"
            className="px-3 py-6 text-center text-footnote text-text-secondary"
          >
            {emptyText}
          </p>
        ) : (
          (() => {
            let flatIndex = 0;
            return groups.map((group) => (
              <section key={group.id} className="mb-1 last:mb-0">
                {group.label ? (
                  <h3 className="px-2 pb-1 pt-2 text-footnote-medium text-text-secondary">
                    {group.label}
                  </h3>
                ) : null}
                <div className="flex flex-col">
                  {group.items.map((item) => {
                    const Icon = item.icon ?? DEFAULT_KIND_ICONS[item.kind] ?? Search;
                    const index = flatIndex++;
                    const isActive = index === activeIndex;
                    return (
                      <button
                        key={item.id}
                        id={`command-palette-option-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-testid="command-palette-result"
                        data-kind={item.kind}
                        data-active={isActive ? "true" : "false"}
                        onMouseEnter={() => onActiveIndexChange?.(index)}
                        onClick={item.action}
                        className={cn(
                          "flex min-h-12 w-full items-center gap-3 rounded-12 p-1.5 text-left transition-colors duration-150",
                          isActive ? "bg-fill-secondary" : "hover:bg-fill-secondary",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className="inline-flex size-8 shrink-0 items-center justify-center text-text-primary"
                        >
                          <Icon className="size-5" />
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
            ));
          })()
        )}
      </div>
    </ModalDialog>
  );
}
