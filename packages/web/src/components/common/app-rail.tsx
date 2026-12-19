import { useState, type ComponentType, type ReactNode } from "react";
import { AlignJustify } from "lucide-react";
import { cn } from "../../lib/utils";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { Tooltip } from "../ui/tooltip";

export interface AppRailItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  active?: boolean;
  badge?: boolean;
  testId: string;
  onClick: () => void;
}

export interface AppRailMenuItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  shortcut?: string;
  testId?: string;
  separatorBefore?: boolean;
}

export interface AppRailProps {
  ariaLabel: string;
  profileName: string;
  avatarSlot: ReactNode;
  items: AppRailItem[];
  headerSlot?: ReactNode;
  onCreate?: () => void;
  createLabel?: string;
  createTestId?: string;
  footerSlot?: ReactNode;
  menuLabel?: string;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  menuItems: AppRailMenuItem[];
  onMenuSelect: (id: string) => void;
  menuTestId?: string;
  onPreferencesClick?: () => void;
  preferencesTestId?: string;
  preferencesLabel?: string;
  preferencesShortcut?: string;
}

export function AppRail({
  ariaLabel,
  profileName,
  avatarSlot,
  items,
  headerSlot,
  onCreate,
  createLabel,
  createTestId,
  footerSlot,
  menuLabel = "Menu",
  menuOpen,
  onMenuOpenChange,
  menuItems,
  onMenuSelect,
  menuTestId = "rail-menu-popover",
  onPreferencesClick,
  preferencesTestId = "rail-menu",
  preferencesLabel,
  preferencesShortcut,
}: AppRailProps) {
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(
    null,
  );
  const floatingItems: FloatingMenuItem[] = menuItems.map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon,
    shortcut: item.shortcut,
    testId: item.testId,
    separatorBefore: item.separatorBefore,
  }));
  if (onPreferencesClick) {
    floatingItems.push({
      id: "__preferences__",
      label: preferencesLabel ?? "Settings",
      icon: AlignJustify,
      shortcut: preferencesShortcut,
      separatorBefore: true,
      testId: "rail-menu-settings",
    });
  }

  return (
    <nav
      data-testid="icon-rail"
      data-print-hidden
      aria-label={ariaLabel}
      className="hidden w-[72px] shrink-0 flex-col items-center bg-transparent py-3 text-text-primary md:flex"
    >
      {headerSlot}
      <button
        type="button"
        data-testid="rail-assistant-avatar"
        aria-label={profileName}
        title={profileName}
        onClick={() => items[0]?.onClick()}
        className="mt-1 inline-flex h-14 w-[72px] shrink-0 items-center justify-center"
      >
        {avatarSlot}
      </button>

      <div className="mt-1 flex flex-col items-center">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Tooltip key={item.testId} content={item.label} side="right">
              <button
                type="button"
                data-testid={item.testId}
                aria-label={item.label}
                aria-current={item.active ? "page" : undefined}
                onClick={item.onClick}
                className="group relative inline-flex h-14 w-[72px] items-center justify-center"
              >
                <span
                  className={cn(
                    "relative inline-flex size-11 items-center justify-center rounded-full transition-colors duration-200",
                    item.active
                      ? "bg-fill-secondary text-text-primary"
                      : "text-text-primary hover:bg-fill-secondary",
                  )}
                >
                  <Icon className="size-8" strokeWidth={1.7} />
                  {item.badge ? (
                    <span
                      data-testid={`${item.testId}-badge`}
                      className="absolute right-2 top-2 size-1.5 rounded-full bg-accent"
                    />
                  ) : null}
                </span>
              </button>
            </Tooltip>
          );
        })}
      </div>

      {onCreate ? (
        <div className="mt-4 flex w-full flex-col items-center border-t border-fill-divider pt-4">
          <Tooltip content={createLabel ?? "Create"} side="right">
            <button
              type="button"
              data-testid={createTestId}
              aria-label={createLabel}
              onClick={onCreate}
              className="inline-flex h-14 w-[72px] items-center justify-center"
            >
              <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden
                  className="size-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="4" y="4" width="16" height="16" rx="4" />
                  <path d="M12 8v8M8 12h8" strokeLinecap="round" />
                </svg>
              </span>
            </button>
          </Tooltip>
        </div>
      ) : null}

      <div className="mt-auto flex flex-col items-center">
        {footerSlot}
        <button
          type="button"
          data-testid={preferencesTestId}
          aria-label={menuLabel}
          title={menuLabel}
          onClick={() => {
            const next = !menuOpen;
            if (next) {
              const height = floatingItems.length * 36 + 16;
              const viewportHeight =
                typeof window !== "undefined" ? window.innerHeight : 800;
              setMenuAnchor({ x: 76, y: Math.max(8, viewportHeight - height - 56) });
            } else {
              setMenuAnchor(null);
            }
            onMenuOpenChange(next);
          }}
          className="inline-flex h-14 w-[72px] items-center justify-center"
        >
          <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
            <AlignJustify className="size-7" strokeWidth={1.8} />
          </span>
        </button>
      </div>

      <FloatingMenu
        position={menuOpen ? (menuAnchor ?? { x: 76, y: 600 }) : null}
        items={floatingItems}
        testId={menuTestId}
        onClose={() => {
          setMenuAnchor(null);
          onMenuOpenChange(false);
        }}
        onSelect={(id) => {
          setMenuAnchor(null);
          onMenuOpenChange(false);
          if (id === "__preferences__") {
            onPreferencesClick?.();
            return;
          }
          onMenuSelect(id);
        }}
      />
    </nav>
  );
}
