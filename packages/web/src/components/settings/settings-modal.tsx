import { useEffect, useState } from "react";
import {
  CircleHelp,
  Cog,
  Globe,
  Hand,
  KeyRound,
  Lock,
  MessageCircle,
  MonitorSmartphone,
  Plug,
  Route,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { IconButton } from "../ui/icon-button";
import { ModalDialog } from "../ui/modal-dialog";
import type { AccentColor, Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { SettingsView } from "../views/settings-view";
import {
  BrowserSettingsPanel,
  NotificationsRoutinesPanel,
  VaultSettingsPanel,
} from "./settings-panels";
import { PermissionsSettingsPanel } from "./permissions-settings-panel";
import { DataControlsPanel } from "./data-controls-panel";
import { DevicesPanel, HelpPanel, LegalPanel, WalletPanel } from "./info-panels";
import { GeneralSettingsPanel } from "./general-settings-panel";
import { SettingsNav } from "../common/settings-nav";
import { ConnectorsView } from "../views/connectors-view";

export type SettingsTab =
  | "general"
  | "models"
  | "browser"
  | "connectors"
  | "vault"
  | "permissions"
  | "notifications"
  | "data"
  | "wallet"
  | "devices"
  | "help"
  | "legal";

const TAB_META: Array<{
  id: SettingsTab;
  label: string;
  paneTitle?: string;
  icon: LucideIcon;
}> = [
  { id: "general", label: "General", icon: Cog },
  { id: "models", label: "Models & providers", icon: Route },
  { id: "browser", label: "Browser", icon: Globe },
  { id: "connectors", label: "Connectors", icon: Plug },
  { id: "wallet", label: "Wallet", icon: Wallet },
  {
    id: "vault",
    label: "Secure Store",
    paneTitle: "Secure credential storage",
    icon: KeyRound,
  },
  { id: "permissions", label: "Permissions", icon: Hand },
  { id: "notifications", label: "Channels", icon: MessageCircle },
  { id: "devices", label: "Devices", icon: MonitorSmartphone },
  { id: "data", label: "Data controls", icon: Lock },
  { id: "help", label: "Help & support", icon: CircleHelp },
  { id: "legal", label: "Legal", icon: ShieldCheck },
];

export function SettingsModal({
  onClose,
  theme,
  onSetTheme,
  accent,
  onSetAccent,
  initialTab = "general",
  openMemoryManager = false,
  onOpenMemoryManagerHandled,
  onOpenLibrary,
  onOpenSpaceById,
  onSignOut,
}: {
  onClose: () => void;
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
  initialTab?: SettingsTab;
  openMemoryManager?: boolean;
  onOpenMemoryManagerHandled?: () => void;
  onOpenLibrary?: () => void;
  onOpenSpaceById?: (spaceId: string) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [usageFocusSignal, setUsageFocusSignal] = useState(0);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const activeMeta = TAB_META.find((item) => item.id === tab) ?? TAB_META[0]!;
  const ActiveIcon = activeMeta.icon;
  const selectTab = (next: SettingsTab) => {
    setUsageFocusSignal(0);
    setTab(next);
  };
  const openUsageAndBudget = () => {
    setTab("general");
    setUsageFocusSignal((value) => value + 1);
  };

  return (
    <ModalDialog
      title={t("Settings")}
      size="lg"
      onClose={onClose}
      testId="settings-modal"
      panelClassName="flex h-[min(600px,90vh)] max-w-[800px] overflow-hidden p-0"
    >
      <SettingsNav
        title={t("Settings")}
        items={TAB_META.map((item) => ({
          id: item.id,
          label: t(item.label),
          icon: item.icon,
        }))}
        activeId={tab}
        onSelect={(id) => selectTab(id as SettingsTab)}
        signOutLabel={t("Sign out")}
        onSignOut={onSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-[17px] sm:pl-8 sm:pr-4">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-fill-secondary text-text-secondary sm:hidden">
            <ActiveIcon className="size-4" aria-hidden="true" />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-title-3-emphasized text-text-primary">
            {t(activeMeta.paneTitle ?? activeMeta.label)}
          </h2>
          <IconButton
            icon={X}
            size={28}
            variant="elevated"
            testId="settings-close"
            label={t("Close")}
            onClick={onClose}
            className="bg-fill-primary"
          />
        </header>

        <div className="flex gap-1 overflow-x-auto border-b border-fill-divider px-4 pb-2 sm:hidden">
          {TAB_META.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`settings-mobile-tab-${item.id}`}
              onClick={() => selectTab(item.id)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-caption-1 font-medium",
                tab === item.id
                  ? "bg-text-primary text-fill-primary"
                  : "bg-fill-secondary text-text-secondary",
              )}
            >
              {t(item.label)}
            </button>
          ))}
        </div>

        <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-2 sm:pl-8 sm:pr-6">
          {tab === "general" ? (
            <GeneralSettingsPanel
              theme={theme}
              onSetTheme={onSetTheme}
              accent={accent}
              onSetAccent={onSetAccent}
              focusUsageSignal={usageFocusSignal}
              onFocusUsageHandled={() => setUsageFocusSignal(0)}
            />
          ) : null}
          {tab === "models" ? (
            <SettingsView theme={theme} onSetTheme={onSetTheme} embedded modelsOnly />
          ) : null}
          {tab === "browser" ? <BrowserSettingsPanel /> : null}
          {tab === "connectors" ? <ConnectorsView embedded /> : null}
          {tab === "wallet" ? <WalletPanel onOpenUsage={openUsageAndBudget} /> : null}
          {tab === "vault" ? <VaultSettingsPanel /> : null}
          {tab === "permissions" ? (
            <PermissionsSettingsPanel
              onOpenTab={setTab}
              onOpenLibrary={onOpenLibrary}
              onOpenSpaceById={onOpenSpaceById}
            />
          ) : null}
          {tab === "notifications" ? <NotificationsRoutinesPanel /> : null}
          {tab === "devices" ? <DevicesPanel /> : null}
          {tab === "data" ? (
            <DataControlsPanel
              openMemoryManager={openMemoryManager}
              onOpenMemoryManagerHandled={onOpenMemoryManagerHandled}
            />
          ) : null}
          {tab === "help" ? <HelpPanel /> : null}
          {tab === "legal" ? <LegalPanel /> : null}
        </div>
      </div>
    </ModalDialog>
  );
}
