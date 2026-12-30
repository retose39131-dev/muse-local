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
    <div data-testid="settings-notifications-panel" className="flex flex-col gap-6">
      <p className="text-subheadline text-text-primary">
        {t("Choose which channels and Run events trigger proactive notifications. Delivery failures are logged and never block a Run.")}
      </p>
      <section className="flex flex-col gap-2">
        <h3 className="text-subheadline-emphasized text-text-secondary">
          {t("Notifications")}
        </h3>
        <NotificationSettingsPanel embedded />
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-subheadline-emphasized text-text-secondary">
          {t("Scheduled Routines")}
        </h3>
        <RoutinesView embedded />
      </section>
    </div>
  );
}
