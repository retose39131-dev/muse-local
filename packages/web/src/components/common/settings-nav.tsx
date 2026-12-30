import type { ComponentType } from "react";
import { LogOut } from "lucide-react";
import { cn } from "../../lib/utils";

export interface SettingsNavItem {
  id: string;
  label: string;
  icon: ComponentType<{
    className?: string;
    strokeWidth?: number;
    "aria-hidden"?: boolean;
  }>;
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
        "hidden w-[217px] shrink-0 flex-col border-r border-fill-divider px-4 pb-4 pt-[17px] sm:flex",
        className,
      )}
    >
      <h2 className="px-2 pb-4 text-title-3-emphasized text-text-primary">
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
                "flex h-8 w-full items-center gap-2.5 rounded-12 px-2 py-1.5 text-left text-subheadline text-text-primary transition-colors duration-150",
                active
                  ? "bg-fill-secondary-elevated font-medium"
                  : "hover:bg-fill-secondary-elevated",
              )}
            >
              <Icon className="size-5 shrink-0" strokeWidth={1.65} aria-hidden />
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
          className="mt-2 flex h-8 w-full items-center gap-2.5 rounded-12 px-2 py-1.5 text-left text-subheadline text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated"
        >
          <LogOut className="size-5 shrink-0" strokeWidth={1.65} aria-hidden />
          <span className="truncate">{signOutLabel}</span>
        </button>
      ) : null}
    </aside>
  );
}
