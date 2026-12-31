import { useRef, useState } from "react";
import { Check, MoreHorizontal, Reply, Smile } from "lucide-react";
import type { ChatMessageDto } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { formatDateSeparator } from "../../../lib/time";
import { MessageActions } from "../../common/message-actions";
import {
  MESSAGE_CONTEXT_MENU_WIDTH,
  MessageContextMenu,
} from "../../common/message-context-menu";
import { Badge } from "../../ui/badge";
import { EmojiPicker } from "../../ui/emoji-picker";
import { menuPositionFromTrigger } from "../../ui/floating-menu";

export interface ExternalMessageContextMenu {
  x: number;
  y: number;
  selectedText: string;
}

export interface ChatMessageActionsProps {
  message: ChatMessageDto;
  isOwner: boolean;
  copied: boolean;
  externalMenu?: ExternalMessageContextMenu | null;
  onCloseExternalMenu?: () => void;
  getSelectedText?: () => string;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto, selectedText?: string) => void;
  onShare?: (message: ChatMessageDto) => void;
  onViewSources?: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
}

export function ChatMessageActions({
  message,
  isOwner,
  copied,
  externalMenu = null,
  onCloseExternalMenu,
  getSelectedText,
  onReply,
  onCopy,
  onShare,
  onViewSources,
  onToggleReaction,
  onDeleteMessage,
}: ChatMessageActionsProps) {
  const { t, locale } = useI18n();
  const [emojiPosition, setEmojiPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [menuState, setMenuState] = useState<ExternalMessageContextMenu | null>(
    null,
  );
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);

  const openEmojiPicker = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setEmojiPosition({
      x: Math.max(8, rect.left - 190),
      y: rect.bottom + 6,
    });
  };

  const closeMenu = () => {
    setMenuState(null);
    onCloseExternalMenu?.();
  };

  const openMoreMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    moreTriggerRef.current = event.currentTarget;
    if (menuState) {
      closeMenu();
      return;
    }
    onCloseExternalMenu?.();
    const pos = menuPositionFromTrigger(
      event.currentTarget,
      MESSAGE_CONTEXT_MENU_WIDTH,
    );
    setMenuState({
      x: pos.x,
      y: pos.y,
      selectedText: getSelectedText?.() ?? "",
    });
  };

  const activeMenu = externalMenu ?? menuState;
  const activeMenuPosition = activeMenu
    ? { x: activeMenu.x, y: activeMenu.y }
    : null;
  const activeSelectedText = activeMenu?.selectedText || undefined;

  const moreItem = {
    id: "more",
    label: t("More options"),
    icon: MoreHorizontal,
    onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => {
      // Preserve highlighted bubble text so clicking More -> Copy copies selection.
      event.preventDefault();
    },
    onClick: openMoreMenu,
  };

  const actionItems = isOwner
    ? [
        {
          id: "reply",
          label: t("Reply"),
          icon: Reply,
          onClick: () => onReply(message),
        },
        moreItem,
      ]
    : [
        {
          id: "mood",
          label: t("Leave a reaction"),
          icon: Smile,
          onClick: openEmojiPicker,
        },
        {
          id: "reply",
          label: t("Reply"),
          icon: Reply,
          onClick: () => onReply(message),
        },
        moreItem,
      ];

  return (
    <>
      <div className="mt-0.5 flex shrink-0 flex-col items-start gap-0.5">
        <MessageActions
          visible={false}
          items={actionItems}
          className="mt-0.5 shrink-0"
        />
        {copied ? (
          <Badge
            data-testid="copy-feedback"
            role="status"
            tone="neutral"
            size="sm"
          >
            <Check aria-hidden="true" />
            {t("Copied")}
          </Badge>
        ) : null}
      </div>
      <EmojiPicker
        position={emojiPosition}
        ariaLabel={t("Reactions")}
        onClose={() => setEmojiPosition(null)}
        onSelect={(emoji) => {
          setEmojiPosition(null);
          onToggleReaction(message.id, emoji);
        }}
      />
      <MessageContextMenu
        position={activeMenuPosition}
        triggerRef={moreTriggerRef}
        testId="message-more-menu"
        timestampLabel={formatDateSeparator(message.createdAt, new Date(), locale)}
        activeReactions={(message.reactions ?? []).map((item) => item.emoji)}
        copied={copied}
        canDelete={message.status !== "streaming"}
        showViewSources={!isOwner}
        onClose={closeMenu}
        onToggleReaction={(emoji) => onToggleReaction(message.id, emoji)}
        onReply={() => onReply(message)}
        onCopy={() => onCopy(message, activeSelectedText)}
        onShare={onShare ? () => onShare(message) : undefined}
        onViewSources={onViewSources ? () => onViewSources(message) : undefined}
        onDelete={() => onDeleteMessage(message.id)}
      />
    </>
  );
}
