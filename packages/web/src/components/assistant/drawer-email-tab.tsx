import { useState } from "react";
import type { EmailInboxController } from "../../hooks/use-email-inbox";
import { useI18n } from "../../lib/i18n";
import { EmailInboxPanel } from "../common/email-inbox-panel";

export interface DrawerEmailTabProps {
  emailInbox: EmailInboxController;
  onOpenSettings?: (tab?: "connectors") => void;
  onSendPrompt?: (prompt: string) => void;
}

export function DrawerEmailTab({
  emailInbox,
  onOpenSettings,
  onSendPrompt,
}: DrawerEmailTabProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <div data-testid="assistant-email-panel" className="flex flex-col gap-3">
      <EmailInboxPanel
        title={t("Inbox")}
        settingsLabel={t("Email settings")}
        loading={emailInbox.loading}
        refreshing={emailInbox.refreshing}
        connected={emailInbox.connected}
        items={emailInbox.messages}
        selectedId={selectedId}
        detailLoading={
          selectedId !== null && emailInbox.loadingDetailId === selectedId
        }
        detailError={emailInbox.detailError}
        detailLoadingLabel={t("Loading email body…")}
        detailErrorLabel={t(
          "Unable to load full email. Showing the preview instead.",
        )}
        redactedNoticeFallbackLabel={t(
          "Sentinel redacted sensitive content from this email.",
        )}
        recipientsLabel={t("Recipients")}
        ccLabel={t("Cc")}
        error={emailInbox.error}
        emptyTitle={
          emailInbox.error
            ? t("Unable to load Gmail inbox")
            : emailInbox.connected
              ? t("No messages yet")
              : t("Gmail inbox not connected")
        }
        emptyDescription={t(
          "Connect Gmail to see recent messages here and click one to discuss it with Muse.",
        )}
        connectLabel={t("Connect Gmail")}
        backLabel={t("Back to inbox")}
        discussLabel={t("Discuss with Muse")}
        draftReplyLabel={t("Draft reply")}
        refreshLabel={t("Refresh inbox")}
        onRefresh={() => {
          void emailInbox.refresh();
          if (selectedId) {
            void emailInbox.loadMessageDetail(selectedId, { force: true });
          }
        }}
        onConnect={() => onOpenSettings?.("connectors")}
        onOpenSettings={() => onOpenSettings?.("connectors")}
        onSelectItem={(item) => {
          setSelectedId(item.id);
          void emailInbox.loadMessageDetail(item.id);
        }}
        onBack={() => {
          emailInbox.cancelDetailLoad?.();
          setSelectedId(null);
        }}
        onDiscuss={(item) => {
          onSendPrompt?.(
            t(
              "Help me review and discuss this email: {subject} (from {sender})\n\n{preview}",
              {
                subject: item.subject,
                sender: item.sender,
                preview: item.body || item.preview,
              },
            ),
          );
        }}
        onDraftReply={(item) => {
          onSendPrompt?.(
            t(
              "Help me draft a reply to this email: {subject} (from {sender})\n\n{preview}",
              {
                subject: item.subject,
                sender: item.sender,
                preview: item.body || item.preview,
              },
            ),
          );
        }}
      />
    </div>
  );
}
