import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import type { PrefillDraftRequest } from "../../hooks/use-shell-space-stage";
import { useI18n } from "../../lib/i18n";
import { FloatingAssistantAvatar } from "../common/floating-assistant-avatar";
import { FloatingChatPill } from "../common/floating-chat-pill";
import { Button } from "../ui/button";
import { MainChatView } from "../views/main-chat-view";

export interface ShellSideChatProps {
  profileName: string;
  statusLabel: string;
  avatarSlot: ReactNode;
  assistantOpen: boolean;
  reviewActive?: boolean;
  globalPendingApprovalCount?: number;
  prefillDraft: PrefillDraftRequest | null;
  onPrefillDraftConsumed: () => void;
  onOpenAssistant: () => void;
  onOpenApprovals: () => void;
  onOpenActivity: () => void;
  onOpenFullChat: () => void;
  onClose: () => void;
  onOpenSpace: (artifact: ArtifactDto) => void;
}

/**
 * Global 411px side-by-side Main Chat column matching real Meta Muse:
 * slides out directly right of the 72px Rail when opening side chat from a
 * Space, Feed/Ideas/Goals, or clicking "+ Create space".
 */
export function ShellSideChat({
  profileName,
  statusLabel,
  avatarSlot,
  assistantOpen,
  reviewActive = false,
  globalPendingApprovalCount = 0,
  prefillDraft,
  onPrefillDraftConsumed,
  onOpenAssistant,
  onOpenApprovals,
  onOpenActivity,
  onOpenFullChat,
  onClose,
  onOpenSpace,
}: ShellSideChatProps) {
  const { t } = useI18n();
  return (
    <aside
      data-testid="side-by-side-chat"
      aria-label={t("Main chat")}
      className="relative flex h-full w-[411px] max-w-[92vw] shrink-0 flex-col border-r border-fill-divider bg-bg-primary max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-24 bg-gradient-to-b from-bg-primary via-bg-primary/85 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex items-start justify-between px-4">
        <FloatingChatPill
          label={t("Chat")}
          testId="side-chat-open-full"
          onClick={onOpenFullChat}
        />
        {!assistantOpen ? (
          <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2">
            <FloatingAssistantAvatar
              name={profileName}
              statusLabel={statusLabel}
              avatarSlot={avatarSlot}
              onOpen={onOpenAssistant}
              open={assistantOpen}
              openLabel={t("Open assistant panel")}
              compact
              testId="side-chat-floating-avatar"
            />
          </div>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="side-chat-close"
          aria-label={t("Close")}
          title={t("Close")}
          onClick={onClose}
          className="pointer-events-auto bg-fill-blur-thick text-text-secondary shadow-elevation-1 backdrop-blur-[36px] hover:bg-fill-secondary hover:text-text-primary"
        >
          <X strokeWidth={1.75} />
        </Button>
      </div>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto">
        <MainChatView
          threadId="main"
          assistantOpen={assistantOpen}
          reviewActive={reviewActive}
          globalPendingApprovalCount={globalPendingApprovalCount}
          sidePane
          prefillDraft={prefillDraft}
          onPrefillDraftConsumed={onPrefillDraftConsumed}
          onOpenActivity={onOpenActivity}
          onOpenApprovals={onOpenApprovals}
          onOpenSpace={onOpenSpace}
        />
      </div>
    </aside>
  );
}
