import { ChannelsSettingsPanel } from "./channels-settings-panel";

export {
  BROWSER_PERMISSION_ITEMS,
  BrowserSettingsPanel,
  type BrowserPermissionItem,
} from "./browser-settings-panel";
export { VaultSettingsPanel } from "./vault-settings-panel";

/** Combined settings view for channels, notifications and scheduled Routines. */
export function NotificationsRoutinesPanel() {
  return <ChannelsSettingsPanel />;
}
