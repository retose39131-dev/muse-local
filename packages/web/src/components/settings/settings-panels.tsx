import { useI18n } from "../../lib/i18n";
import { NotificationSettingsPanel } from "../views/notification-settings-panel";
import { RoutinesView } from "../views/routines-view";

export {
  BROWSER_PERMISSION_ITEMS,
  BrowserSettingsPanel,
  type BrowserPermissionItem,
} from "./browser-settings-panel";
export { VaultSettingsPanel } from "./vault-settings-panel";

/** Combined settings view for notifications and scheduled Routines. */
export function NotificationsRoutinesPanel() {
  const { t } = useI18n();
  return (
    <div
      data-testid="settings-notifications-panel"
      className="flex flex-col gap-6"
    >
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {t("Notifications")}
        </h3>
        <NotificationSettingsPanel />
      </section>
      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {t("Scheduled Routines")}
        </h3>
        <RoutinesView />
      </section>
    </div>
  );
}
