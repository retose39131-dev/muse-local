import { useEffect, useRef, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";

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

const MENU_WIDTH = 224;
const MENU_ITEM_HEIGHT = 36;

export function FloatingMenu({
  position,
  items,
  onSelect,
  onClose,
  testId = "floating-menu",
  width = MENU_WIDTH,
}: FloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!position) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [position, onClose]);

  if (!position) return null;
  const viewportWidth =
    typeof window !== "undefined" ? window.innerWidth : 1440;
  const viewportHeight =
    typeof window !== "undefined" ? window.innerHeight : 900;
  const estimatedHeight = items.length * MENU_ITEM_HEIGHT + 16;
  const left = Math.max(8, Math.min(position.x, viewportWidth - width - 8));
  const top = Math.max(
    8,
    Math.min(position.y, viewportHeight - estimatedHeight - 8),
  );

  const menu = (
    <div
      ref={menuRef}
      data-testid={testId}
      role="menu"
      style={{ left, top, width }}
      className="muse-backdrop-in fixed z-[90] flex flex-col rounded-16 bg-fill-blur-thick p-1.5 text-text-primary shadow-elevation-3 backdrop-blur-[36px]"
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.id}>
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
              {Icon ? (
                <Icon className="size-[15px] shrink-0" aria-hidden />
              ) : null}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.shortcut ? (
                <span className="shrink-0 text-caption-1 text-text-secondary">
                  {item.shortcut}
                </span>
              ) : null}
            </button>
          </div>
        );
      })}
    </div>
  );
  if (typeof document === "undefined") return menu;
  return createPortal(menu, document.body);
}
