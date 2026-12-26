import {
  AlignJustify,
  CheckSquare,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  MessageCircle,
  Newspaper,
  Settings,
} from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { ViewId } from "../../lib/navigation";
import { cn } from "../../lib/utils";

export interface ShellMobileHeaderProps {
  isMobile: boolean;
  menuOpen: boolean;
  onOpenSidebar: () => void;
  onToggleMenu: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
}

export function ShellMobileHeader({
  isMobile,
  menuOpen,
  onOpenSidebar,
  onToggleMenu,
  onOpenShortcuts,
  onOpenSettings,
}: ShellMobileHeaderProps) {
  const { t } = useI18n();
  if (!isMobile) return null;
  return (
    <>
      <div
        data-print-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-20 h-16 bg-gradient-to-b from-bg-primary via-bg-primary/90 to-transparent md:hidden"
      />
      <div
        data-print-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3 md:hidden"
      >
        <button
          type="button"
          data-testid="sidebar-toggle"
          aria-label={t("Open navigation")}
          onClick={onOpenSidebar}
          className="pointer-events-auto inline-flex size-9 items-center justify-center rounded-full border border-fill-divider bg-fill-primary text-text-primary shadow-sm backdrop-blur"
        >
          <AlignJustify className="size-4" />
        </button>
        <button
          type="button"
          data-testid="mobile-more-button"
          aria-label={t("Menu")}
          onClick={onToggleMenu}
          className="pointer-events-auto inline-flex size-9 items-center justify-center rounded-full border border-fill-divider bg-fill-primary text-text-primary shadow-sm backdrop-blur"
        >
          <span className="text-[18px] leading-none">···</span>
        </button>
      </div>

      {menuOpen ? (
        <div
          data-testid="mobile-menu-popover"
          data-print-hidden
          className="fixed right-4 top-14 z-50 w-[224px] overflow-hidden rounded-2xl border border-fill-divider bg-fill-primary p-1.5 shadow-[0_18px_50px_-20px_rgba(17,24,39,0.35)]"
        >
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-text-primary hover:bg-fill-secondary"
          >
            <Keyboard className="size-4" />
            {t("Keyboard shortcuts")}
          </button>
          <button
            type="button"
            data-testid="mobile-settings-button"
            onClick={onOpenSettings}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] text-text-primary hover:bg-fill-secondary"
          >
            <Settings className="size-4" />
            {t("Settings")}
          </button>
        </div>
      ) : null}
    </>
  );
}

export interface ShellMobileBottomNavProps {
  activeView: ViewId;
  composerFocused: boolean;
  onSelectView: (view: ViewId) => void;
}

export function ShellMobileBottomNav({
  activeView,
  composerFocused,
  onSelectView,
}: ShellMobileBottomNavProps) {
  const { t } = useI18n();
  return (
    <nav
      data-testid="mobile-bottom-nav"
      data-print-hidden
      aria-label={t("Workspace")}
      className={cn(
        "fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-fill-divider bg-fill-primary px-1.5 py-1.5 shadow-[0_16px_35px_-18px_rgba(17,24,39,0.35)] backdrop-blur-xl transition-all duration-200 md:hidden",
        composerFocused && activeView === "main"
          ? "pointer-events-none translate-y-24 opacity-0"
          : "opacity-100",
      )}
    >
      {(
        [
          ["main", "mobile-nav-chat", MessageCircle, t("Chat")],
          ["feed", "mobile-nav-feed", Newspaper, t("Feed")],
          ["ideas", "mobile-nav-ideas", Lightbulb, t("Ideas")],
          ["goals", "mobile-nav-goals", CheckSquare, t("Goals")],
          ["library", "mobile-nav-library", LayoutGrid, t("Library")],
        ] as const
      ).map(([id, testId, Icon, label]) => (
        <button
          key={id}
          type="button"
          data-testid={testId}
          aria-label={label}
          aria-current={activeView === id ? "page" : undefined}
          onClick={() => onSelectView(id)}
          className={cn(
            "inline-flex h-10 w-12 items-center justify-center rounded-full transition",
            activeView === id
              ? "bg-fill-secondary text-text-primary"
              : "text-text-secondary",
          )}
        >
          <Icon className="size-[19px]" strokeWidth={1.8} />
        </button>
      ))}
    </nav>
  );
}
