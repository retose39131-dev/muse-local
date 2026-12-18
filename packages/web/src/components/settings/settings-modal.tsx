import { useEffect, useState } from "react";
import {
  Bell,
  Brain,
  Cog,
  Database,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Plug,
  Route,
  ShieldCheck,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { AccentColor, Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { SettingsView } from "../views/settings-view";
import {
  BrowserSettingsPanel,
  ConnectorsSettingsPanel,
  DataControlsPanel,
  NotificationsRoutinesPanel,
  PermissionsSettingsPanel,
  VaultSettingsPanel,
} from "./settings-panels";
import { GeneralSettingsPanel } from "./general-settings-panel";

export type SettingsTab =
  | "general"
  | "models"
  | "browser"
  | "connectors"
  | "vault"
  | "permissions"
  | "notifications"
  | "data";

const TAB_META: Array<{
  id: SettingsTab;
  label: string;
  navLabel?: string;
  icon: LucideIcon;
}> = [
  { id: "general", label: "General", icon: Cog },
  { id: "models", label: "Models & providers", navLabel: "Models", icon: Route },
  { id: "browser", label: "Browser", icon: Globe },
  { id: "connectors", label: "Connectors", icon: Plug },
  { id: "vault", label: "Secure Store", icon: Lock },
  { id: "permissions", label: "Permissions & security", navLabel: "Permissions", icon: ShieldCheck },
  { id: "notifications", label: "Notifications & routines", navLabel: "Notifications", icon: Bell },
  { id: "data", label: "Data controls", icon: Database },
];

export function SettingsModal({
  onClose,
  theme,
  onSetTheme,
  accent,
  onSetAccent,
  initialTab = "general",
  onSignOut,
}: {
  onClose: () => void;
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
  initialTab?: SettingsTab;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const activeMeta = TAB_META.find((item) => item.id === tab) ?? TAB_META[0]!;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Settings")}
      data-testid="settings-modal"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 p-3 backdrop-blur-[2px] sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="muse-modal-card flex h-[min(680px,90vh)] w-full max-w-[900px] overflow-hidden rounded-[24px] border border-black/[0.06] bg-white shadow-[0_36px_100px_-36px_rgba(17,24,39,0.45)] dark:border-white/10 dark:bg-[#18181B]">
        <aside className="hidden w-[210px] shrink-0 flex-col border-r border-[#E5E7EB] bg-white px-2.5 py-4 sm:flex dark:border-white/10 dark:bg-[#18181B]">
          <h2 className="px-3 pb-3 pt-1 text-[20px] font-semibold tracking-[-0.02em] text-[#111827] dark:text-zinc-50">
            {t("Settings")}
          </h2>
          <nav className="muse-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {TAB_META.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`settings-nav-${item.id}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-full px-3 py-2.5 text-left text-[13px] font-medium transition",
                    active
                      ? "bg-[#F3F4F6] text-[#111827] dark:bg-white/10 dark:text-white"
                      : "text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-white",
                  )}
                >
                  <Icon className="h-[17px] w-[17px]" strokeWidth={1.9} />
                  <span className="truncate">{t(item.navLabel ?? item.label)}</span>
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            data-testid="settings-sign-out"
            onClick={onSignOut}
            className="mt-2 flex w-full items-center gap-2.5 rounded-full px-3 py-2.5 text-left text-[13px] font-medium text-[#4B5563] transition hover:bg-[#F9FAFB] hover:text-[#111827] dark:text-zinc-400 dark:hover:bg-white/[0.05]"
          >
            <LogOut className="h-[17px] w-[17px]" strokeWidth={1.9} />
            {t("Sign out")}
          </button>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col bg-white dark:bg-[#18181B]">
          <header className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-4 sm:px-7 sm:pt-6">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#F3F4F6] text-[#4B5563] sm:hidden dark:bg-white/10 dark:text-zinc-300">
              {(() => {
                const Icon = activeMeta.icon;
                return <Icon className="h-4 w-4" />;
              })()}
            </span>
            <h3 className="min-w-0 flex-1 truncate text-[20px] font-semibold tracking-[-0.02em] text-[#111827] dark:text-zinc-50">
              {t(activeMeta.label)}
            </h3>
            <button
              type="button"
              data-testid="settings-close"
              aria-label={t("Close")}
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280] transition hover:bg-[#E5E7EB] hover:text-[#111827] dark:bg-white/10 dark:text-zinc-300"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex gap-1 overflow-x-auto border-b border-[#E5E7EB] px-4 pb-2 sm:hidden dark:border-white/10">
            {TAB_META.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`settings-mobile-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[11.5px] font-medium",
                  tab === item.id
                    ? "bg-[#111827] text-white dark:bg-white dark:text-zinc-950"
                    : "bg-[#F3F4F6] text-[#4B5563] dark:bg-white/10 dark:text-zinc-300",
                )}
              >
                {t(item.label)}
              </button>
            ))}
          </div>

          <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-4 sm:px-7">
            {tab === "general" ? (
              <GeneralSettingsPanel
                theme={theme}
                onSetTheme={onSetTheme}
                accent={accent}
                onSetAccent={onSetAccent}
              />
            ) : null}
            {tab === "models" ? (
              <SettingsView theme={theme} onSetTheme={onSetTheme} embedded modelsOnly />
            ) : null}
            {tab === "browser" ? <BrowserSettingsPanel /> : null}
            {tab === "connectors" ? <ConnectorsSettingsPanel /> : null}
            {tab === "vault" ? <VaultSettingsPanel /> : null}
            {tab === "permissions" ? <PermissionsSettingsPanel /> : null}
            {tab === "notifications" ? <NotificationsRoutinesPanel /> : null}
            {tab === "data" ? <DataControlsPanel /> : null}
          </div>
        </div>
      </section>
    </div>
  );
}
