import type { ComponentType } from "react";
import { cn } from "../../lib/utils";
import { AnchoredPopover } from "./anchored-popover";

export interface FloatingMenuItem {
  id: string;
  label: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
  shortcut?: string;
  separatorBefore?: boolean;
}

interface FloatingMenuProps {
  position: { x: number; y: number } | null;
  items: FloatingMenuItem[];
  onSelect: (id: string) => void;
  onClose: () => void;
  testId?: string;
  width?: number;
}

export const FLOATING_MENU_WIDTH = 224;
const MENU_WIDTH = FLOATING_MENU_WIDTH;
const MENU_ITEM_HEIGHT = 36;

/** Anchors a FloatingMenu below a trigger element's right edge. */
export function menuPositionFromTrigger(
  trigger: { getBoundingClientRect(): DOMRect },
  width = FLOATING_MENU_WIDTH,
): { x: number; y: number } {
  const rect = trigger.getBoundingClientRect();
  return { x: rect.right - width, y: rect.bottom + 4 };
}

export function FloatingMenu({
  position,
  items,
  onSelect,
  onClose,
  testId = "floating-menu",
  width = MENU_WIDTH,
}: FloatingMenuProps) {
  const estimatedHeight = items.length * MENU_ITEM_HEIGHT + 16;
  return (
    <AnchoredPopover
      position={position}
      width={width}
      height={estimatedHeight}
      onClose={onClose}
      testId={testId}
      role="menu"
      className="flex flex-col rounded-16 p-1.5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.id} onContextMenu={(event) => event.preventDefault()}>
            {item.separatorBefore ? (
              <div className="my-1 h-px bg-fill-divider" role="separator" />
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-testid={item.testId ?? `floating-menu-${item.id}`}
              disabled={item.disabled}
              onClick={(event) => {
                event.stopPropagation();
                if (item.disabled) return;
                onSelect(item.id);
              }}
              className={cn(
                "flex h-9 w-full items-center gap-2 rounded-12 px-2 py-1.5 text-left text-body-muse transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:cursor-not-allowed disabled:opacity-40",
                item.danger
                  ? "text-text-destructive hover:bg-[color-mix(in_srgb,var(--text-destructive)_8%,transparent)]"
                  : "text-text-primary",
              )}
            >
              {Icon ? <Icon className="size-[15px] shrink-0" aria-hidden /> : null}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.shortcut ? (
                <span className="shrink-0 text-caption-1 text-text-secondary">{item.shortcut}</span>
              ) : null}
            </button>
          </div>
        );
      })}
    </AnchoredPopover>
  );
}
