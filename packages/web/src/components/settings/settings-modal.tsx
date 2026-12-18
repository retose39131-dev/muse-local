import { useEffect, useState } from "react";
import {
  Bell,
  CircleHelp,
  Cog,
  Database,
  Globe,
  Lock,
  Monitor,
  Plug,
  Route,
  ScrollText,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { ModalDialog } from "../ui/modal-dialog";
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
import { SettingsNav } from "../common/settings-nav";
import { SettingRow, SettingsGroup } from "../common/setting-row";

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
  zhLabel: string;
  icon: LucideIcon;
}> = [
  { id: "general", label: "General", zhLabel: "通用", icon: Cog },
  { id: "models", label: "Models & providers", zhLabel: "模型与服务商", icon: Route },
  { id: "browser", label: "Browser", zhLabel: "浏览器", icon: Globe },
  { id: "connectors", label: "Connectors", zhLabel: "连接器", icon: Plug },
  { id: "wallet", label: "Wallet", zhLabel: "钱包", icon: Wallet },
  { id: "vault", label: "Secure Store", zhLabel: "安全存储", icon: Lock },
  { id: "permissions", label: "Permissions & security", zhLabel: "权限", icon: ShieldCheck },
  { id: "notifications", label: "Notifications & routines", zhLabel: "消息渠道", icon: Bell },
  { id: "devices", label: "Devices", zhLabel: "设备", icon: Monitor },
  { id: "data", label: "Data controls", zhLabel: "数据控制", icon: Database },
  { id: "help", label: "Help & support", zhLabel: "帮助与支持", icon: CircleHelp },
  { id: "legal", label: "Legal", zhLabel: "法律信息", icon: ScrollText },
];

function SimpleInfoPanel({
  title,
  description,
  rows,
}: {
  title: string;
  description: string;
  rows: Array<{ label: string; description?: string; value?: string }>;
}) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">{description}</p>
      <SettingsGroup label={title}>
        {rows.map((row) => (
          <SettingRow
            key={row.label}
            label={row.label}
            description={row.description}
            control={
              row.value ? (
                <span className="text-subheadline-medium text-text-secondary">
                  {row.value}
                </span>
              ) : undefined
            }
          />
        ))}
      </SettingsGroup>
    </div>
  );
}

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
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const activeMeta = TAB_META.find((item) => item.id === tab) ?? TAB_META[0]!;
  const labelFor = (item: (typeof TAB_META)[number]) =>
    locale === "zh-CN" ? item.zhLabel : item.label;

  return (
    <ModalDialog
      title={t("Settings")}
      size="lg"
      onClose={onClose}
      testId="settings-modal"
      panelClassName="flex h-[min(600px,90vh)] max-w-[800px] overflow-hidden rounded-[32px] p-0"
    >
      <SettingsNav
        title={t("Settings")}
        items={TAB_META.map((item) => ({
          id: item.id,
          label: labelFor(item),
          icon: item.icon,
        }))}
        activeId={tab}
        onSelect={(id) => setTab(id as SettingsTab)}
        signOutLabel={t("Sign out")}
        onSignOut={onSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-5 sm:px-7">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-fill-secondary text-text-secondary sm:hidden">
            {(() => {
              const Icon = activeMeta.icon;
              return <Icon className="size-4" />;
            })()}
          </span>
          <h3 className="min-w-0 flex-1 truncate text-title-3-emphasized text-text-primary">
            {labelFor(activeMeta)}
          </h3>
          <button
            type="button"
            data-testid="settings-close"
            aria-label={t("Close")}
            onClick={onClose}
            className="inline-flex size-7 items-center justify-center rounded-full bg-fill-blur-thick text-text-primary shadow-elevation-1 backdrop-blur-[36px] transition-colors duration-150 hover:bg-fill-primary"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex gap-1 overflow-x-auto border-b border-fill-divider px-4 pb-2 sm:hidden">
          {TAB_META.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`settings-mobile-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-caption-1 font-medium",
                tab === item.id
                  ? "bg-text-primary text-fill-primary"
                  : "bg-fill-secondary text-text-secondary",
              )}
            >
              {labelFor(item)}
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
          {tab === "wallet" ? (
            <SimpleInfoPanel
              title={t("支付方式")}
              description={t(
                "Muse Local runs entirely on your own infrastructure. Payment methods are not required.",
              )}
              rows={[
                { label: t("支付方式"), value: t("未添加") },
                { label: t("购买记录"), description: t("No purchases") },
                { label: t("预先批准的购买"), description: t("None") },
              ]}
            />
          ) : null}
          {tab === "vault" ? <VaultSettingsPanel /> : null}
          {tab === "permissions" ? <PermissionsSettingsPanel /> : null}
          {tab === "notifications" ? <NotificationsRoutinesPanel /> : null}
          {tab === "devices" ? (
            <SimpleInfoPanel
              title={t("手机和电脑")}
              description={t(
                "Devices currently signed in to this self-hosted Muse Local instance.",
              )}
              rows={[
                {
                  label: t("这台设备"),
                  description: t("当前浏览器"),
                  value: t("已登录"),
                },
              ]}
            />
          ) : null}
          {tab === "data" ? <DataControlsPanel /> : null}
          {tab === "help" ? (
            <SimpleInfoPanel
              title={t("帮助与支持")}
              description={t(
                "Resources for running and troubleshooting your self-hosted Muse Local instance.",
              )}
              rows={[
                { label: t("Muse 帮助中心") },
                { label: t("提交反馈") },
                { label: t("报告问题") },
              ]}
            />
          ) : null}
          {tab === "legal" ? (
            <SimpleInfoPanel
              title={t("法律信息")}
              description={t(
                "Replies are generated by AI and may be inaccurate or inappropriate. Muse Local is self-hosted on your own infrastructure.",
              )}
              rows={[
                { label: t("Muse 隐私政策") },
                { label: t("Muse 补充条款") },
                { label: t("服务条款") },
                { label: t("隐私政策") },
              ]}
            />
          ) : null}
        </div>
      </div>
    </ModalDialog>
  );
}
