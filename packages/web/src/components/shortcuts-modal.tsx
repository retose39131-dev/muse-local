import { useI18n } from "../lib/i18n";
import {
  ShortcutsDialog,
  type ShortcutGroup,
} from "./common/shortcuts-dialog";

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const groups: ShortcutGroup[] = [
    {
      id: "window",
      label: t("Window management"),
      rows: [
        { label: t("Global search"), keys: "⌘K / Ctrl+K" },
        { label: t("Open Settings"), keys: "⌘, / Ctrl+," },
        { label: t("Keyboard shortcuts"), keys: "⌘/ / Ctrl+/" },
        { label: t("Jump back to Main Chat"), keys: "⌘J" },
      ],
    },
    {
      id: "general",
      label: t("General"),
      rows: [
        { label: t("Focus message composer"), keys: "Shift+Esc" },
        { label: t("Stop streaming or close a dialog"), keys: "Esc" },
        { label: t("Close navigation"), keys: "⌘B" },
      ],
    },
    {
      id: "editor",
      label: t("Editor"),
      rows: [
        { label: t("Send message"), keys: "Enter" },
        { label: t("New line"), keys: "Shift+Enter" },
        { label: t("Select all"), keys: "⌘A" },
      ],
    },
    {
      id: "media",
      label: t("Media"),
      rows: [
        { label: t("Play / pause"), keys: "Space" },
        { label: t("Skip forward"), keys: "→" },
        { label: t("Skip back"), keys: "←" },
      ],
    },
  ];
  return (
    <ShortcutsDialog
      groups={groups}
      title={t("Keyboard shortcuts")}
      closeLabel={t("Close")}
      onClose={onClose}
    />
  );
}
