import { useLayoutEffect, useRef, useState } from "react";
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
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";

export interface ShellMobileHeaderProps {
  isMobile: boolean;
  menuOpen: boolean;
  onOpenSidebar: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
}

export function ShellMobileHeader({
  isMobile,
  menuOpen,
  onOpenSidebar,
  onToggleMenu,
  onCloseMenu,
  onOpenShortcuts,
  onOpenSettings,
}: ShellMobileHeaderProps) {
  const { t } = useI18n();
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!isMobile || !menuOpen) {
      setMenuPosition(null);
      return;
    }
    const trigger = moreButtonRef.current;
    setMenuPosition(trigger ? menuPositionFromTrigger(trigger) : null);
  }, [isMobile, menuOpen]);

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
          ref={moreButtonRef}
          data-testid="mobile-more-button"
          aria-label={t("Menu")}
          onClick={onToggleMenu}
          className="pointer-events-auto inline-flex size-9 items-center justify-center rounded-full border border-fill-divider bg-fill-primary text-text-primary shadow-sm backdrop-blur"
        >
          <span className="text-[18px] leading-none">···</span>
        </button>
      </div>

      <FloatingMenu
        position={menuOpen && isMobile ? menuPosition : null}
        onClose={onCloseMenu}
        testId="mobile-menu-popover"
        items={[
          {
            id: "shortcuts",
            label: t("Keyboard shortcuts"),
            icon: Keyboard,
            testId: "mobile-shortcuts-button",
          },
          {
            id: "settings",
            label: t("Settings"),
            icon: Settings,
            testId: "mobile-settings-button",
          },
        ]}
        onSelect={(id) => {
          if (id === "shortcuts") onOpenShortcuts();
          else if (id === "settings") onOpenSettings();
        }}
      />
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
