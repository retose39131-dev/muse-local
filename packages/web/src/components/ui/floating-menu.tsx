import { Fragment, useLayoutEffect, useRef, type ComponentType } from "react";
import { createPortal } from "react-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FloatingMenuItem {
  id: string;
  label: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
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

/** Anchors a FloatingMenu below a trigger element's right edge. */
export function menuPositionFromTrigger(
  trigger: { getBoundingClientRect(): DOMRect },
  width = FLOATING_MENU_WIDTH,
): { x: number; y: number } {
  const rect = trigger.getBoundingClientRect();
  const maxX =
    typeof window !== "undefined"
      ? Math.max(8, window.innerWidth - width - 8)
      : rect.right - width;
  const x = Math.min(Math.max(8, rect.right - width), maxX);
  return { x, y: rect.bottom + 4 };
}

function splitMenuGroups(items: FloatingMenuItem[]): FloatingMenuItem[][] {
  const groups: FloatingMenuItem[][] = [];
  for (const item of items) {
    if (
      groups.length === 0 ||
      (item.separatorBefore && groups[groups.length - 1]!.length > 0)
    ) {
      groups.push([item]);
    } else {
      groups[groups.length - 1]!.push(item);
    }
  }
  return groups;
}

export function FloatingMenu({
  position,
  items,
  onSelect,
  onClose,
  testId = "floating-menu",
  width = MENU_WIDTH,
}: FloatingMenuProps) {
  const open = position !== null;
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    restoreFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);

  if (!position) return null;

  const groups = splitMenuGroups(items);
  const triggerAnchor = (
    <DropdownMenu.Trigger asChild>
      <span
        aria-hidden="true"
        tabIndex={-1}
        style={{
          position: "fixed",
          left: position.x,
          top: position.y,
          width: 0,
          height: 0,
          pointerEvents: "none",
        }}
      />
    </DropdownMenu.Trigger>
  );

  return (
    <DropdownMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      modal={false}
    >
      {typeof document !== "undefined"
        ? createPortal(triggerAnchor, document.body)
        : triggerAnchor}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-testid={testId}
          align="start"
          side="bottom"
          sideOffset={0}
          collisionPadding={8}
          style={{ width }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = restoreFocusRef.current;
            if (previous && previous.isConnected) {
              previous.focus({ preventScroll: true });
            }
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className="muse-backdrop-in flex flex-col rounded-16 bg-fill-blur-thick p-1.5 text-text-primary shadow-elevation-3 outline-none backdrop-blur-[36px]"
        >
          {groups.map((group, groupIndex) => (
            <Fragment key={group[0]?.id ?? groupIndex}>
              {groupIndex > 0 ? (
                <DropdownMenu.Separator className="my-1 h-px bg-fill-divider" />
              ) : null}
              <DropdownMenu.Group>
                {group.map((item) => {
                  const Icon = item.icon;
                  return (
                    <DropdownMenu.Item
                      key={item.id}
                      asChild
                      disabled={item.disabled}
                      onSelect={() => onSelect(item.id)}
                      className={cn(
                        "flex h-9 w-full items-center gap-2 rounded-12 px-2 py-1.5 text-left text-body-muse outline-none transition-colors duration-150 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-fill-secondary-elevated [&_svg]:size-4 [&_svg]:shrink-0",
                        item.danger
                          ? "text-text-destructive data-[highlighted]:bg-[color-mix(in_srgb,var(--text-destructive)_8%,transparent)]"
                          : "text-text-primary",
                      )}
                    >
                      <button
                        type="button"
                        data-testid={item.testId ?? `floating-menu-${item.id}`}
                        disabled={item.disabled}
                      >
                        {Icon ? <Icon aria-hidden /> : null}
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.checked ? (
                          <Check
                            className="text-text-primary"
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        ) : null}
                        {item.shortcut ? (
                          <span className="shrink-0 text-caption-1 text-text-secondary">
                            {item.shortcut}
                          </span>
                        ) : null}
                      </button>
                    </DropdownMenu.Item>
                  );
                })}
              </DropdownMenu.Group>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
