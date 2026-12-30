import type { ComponentType } from "react";
import { cn } from "../../lib/utils";

export interface SettingsNavItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  testId?: string;
}

export interface SettingsNavProps {
  title: string;
  items: SettingsNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  signOutLabel?: string;
  onSignOut?: () => void;
  className?: string;
}

export function SettingsNav({
  title,
  items,
  activeId,
  onSelect,
  signOutLabel,
  onSignOut,
  className,
}: SettingsNavProps) {
  return (
    <aside
      className={cn(
        "hidden w-[217px] shrink-0 flex-col border-r border-fill-divider px-3 pt-4 sm:flex",
        className,
      )}
    >
      <h2 className="px-2 pb-3 text-title-3-emphasized text-text-primary">
        {title}
      </h2>
      <nav className="muse-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={item.testId ?? `settings-nav-${item.id}`}
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(item.id)}
              className={cn(
                "flex h-8 w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-subheadline transition-colors duration-150",
                active
                  ? "bg-fill-secondary-elevated font-medium text-text-primary"
                  : "text-text-primary hover:bg-fill-secondary",
              )}
            >
              <Icon className="size-[18px] shrink-0" strokeWidth={1.65} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
      {onSignOut && signOutLabel ? (
        <button
          type="button"
          data-testid="settings-sign-out"
          onClick={onSignOut}
          className="mb-3 mt-2 flex h-8 w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-subheadline text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden
            className="size-[18px] shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
          >
            <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{signOutLabel}</span>
        </button>
      ) : null}
    </aside>
  );
}
