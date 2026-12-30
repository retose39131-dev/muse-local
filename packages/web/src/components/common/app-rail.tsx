import { useState, type ComponentType, type MouseEvent, type ReactNode } from "react";
import { Settings } from "lucide-react";
import { cn } from "../../lib/utils";
import { FloatingMenu, type FloatingMenuItem } from "../ui/floating-menu";
import { Separator } from "../ui/separator";
import { Tooltip } from "../ui/tooltip";

export interface AppRailItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  active?: boolean;
  badge?: boolean;
  dividerBefore?: boolean;
  dividerAfter?: boolean;
  testId: string;
  onClick: () => void;
}

export interface AppRailPinnedItem {
  id: string;
  label: string;
  active?: boolean;
  testId: string;
  iconSlot: ReactNode;
  onClick: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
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
  showAvatar?: boolean;
  onAvatarClick?: () => void;
  items: AppRailItem[];
  pinnedItems?: AppRailPinnedItem[];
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

/**
 * 72px persistent Left Navigation Rail matching real Meta Muse:
 * - Full-height right divider, no sidebar-collapse button.
 * - Mutually exclusive top 48px assistant avatar (`showAvatar`).
 * - Vertically centered main nav icons + short divider BELOW Library +
 *   scrollable pinned Space icons + "+ Create space".
 * - Bottom double-line "=" menu icon.
 */
export function AppRail({
  ariaLabel,
  profileName,
  avatarSlot,
  showAvatar = true,
  onAvatarClick,
  items,
  pinnedItems = [],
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
      icon: Settings,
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
      className="hidden w-[72px] shrink-0 flex-col items-center border-r border-fill-divider bg-bg-primary py-3 text-text-primary md:flex"
    >
      <div className="flex h-14 w-[72px] shrink-0 items-center justify-center">
        {showAvatar ? (
          <Tooltip content={profileName} side="right">
            <button
              type="button"
              data-testid="rail-assistant-avatar"
              aria-label={profileName}
              title={profileName}
              onClick={onAvatarClick ?? (() => items[0]?.onClick())}
              className="inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-fill-divider transition-transform duration-150 hover:scale-[1.04]"
            >
              {avatarSlot}
            </button>
          </Tooltip>
        ) : null}
      </div>

      <div className="my-auto flex flex-col items-center">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.testId} className="flex flex-col items-center">
              {item.dividerBefore ? (
                <Separator className="my-2 w-6 shrink-0" />
              ) : null}
              <Tooltip content={item.label} side="right">
                <button
                  type="button"
                  data-testid={item.testId}
                  aria-label={item.label}
                  aria-current={item.active ? "page" : undefined}
                  onClick={item.onClick}
                  className="group relative inline-flex h-[52px] w-[72px] items-center justify-center"
                >
                  <span
                    className={cn(
                      "relative inline-flex size-11 items-center justify-center rounded-full transition-colors duration-200",
                      item.active
                        ? "bg-fill-secondary text-text-primary"
                        : "text-text-primary hover:bg-fill-secondary",
                    )}
                  >
                    <Icon className="size-6" strokeWidth={1.65} />
                    {item.badge ? (
                      <span
                        data-testid={`${item.testId}-badge`}
                        className="absolute right-2.5 top-2.5 size-1.5 rounded-full bg-accent"
                      />
                    ) : null}
                  </span>
                </button>
              </Tooltip>
              {item.dividerAfter ? (
                <Separator className="my-2 w-6 shrink-0" />
              ) : null}
            </div>
          );
        })}

        {items.length > 0 &&
        (pinnedItems.length > 0 || Boolean(onCreate)) &&
        !items[items.length - 1]?.dividerAfter ? (
          <Separator
            data-testid="rail-spaces-divider"
            className="my-2 w-6 shrink-0"
          />
        ) : null}

        {pinnedItems.length > 0 ? (
          <div
            data-testid="rail-pinned-spaces-list"
            className="muse-scrollbar flex max-h-[34vh] w-[72px] flex-col items-center overflow-x-hidden overflow-y-auto"
          >
            {pinnedItems.map((pinned) => (
              <Tooltip key={pinned.id} content={pinned.label} side="right">
                <button
                  type="button"
                  data-testid={pinned.testId}
                  data-space-id={pinned.id}
                  aria-label={pinned.label}
                  aria-current={pinned.active ? "page" : undefined}
                  onClick={pinned.onClick}
                  onContextMenu={pinned.onContextMenu}
                  className="group relative inline-flex h-[52px] w-[72px] shrink-0 items-center justify-center"
                >
                  <span
                    className={cn(
                      "inline-flex size-11 items-center justify-center rounded-full transition-colors duration-200",
                      pinned.active
                        ? "bg-fill-secondary"
                        : "hover:bg-fill-secondary",
                    )}
                  >
                    {pinned.iconSlot}
                  </span>
                </button>
              </Tooltip>
            ))}
          </div>
        ) : null}

        {onCreate ? (
          <Tooltip content={createLabel ?? "Create"} side="right">
            <button
              type="button"
              data-testid={createTestId}
              aria-label={createLabel}
              onClick={onCreate}
              className="inline-flex h-[52px] w-[72px] items-center justify-center"
            >
              <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden
                  className="size-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.65"
                >
                  <rect x="4" y="4" width="16" height="16" rx="4" />
                  <path d="M12 8v8M8 12h8" strokeLinecap="round" />
                </svg>
              </span>
            </button>
          </Tooltip>
        ) : null}
      </div>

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
              setMenuAnchor({
                x: 76,
                y: Math.max(8, viewportHeight - height - 56),
              });
            } else {
              setMenuAnchor(null);
            }
            onMenuOpenChange(next);
          }}
          className="inline-flex h-12 w-[72px] items-center justify-center"
        >
          <span className="inline-flex size-11 items-center justify-center rounded-full text-text-primary transition-colors duration-200 hover:bg-fill-secondary">
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              className="size-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            >
              <path d="M4.5 9.5h15" />
              <path d="M4.5 14.5h15" />
            </svg>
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
