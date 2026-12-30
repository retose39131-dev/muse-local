import { useState } from "react";
import { Check, Copy, MoreHorizontal, Reply, Smile, Trash2 } from "lucide-react";
import type { ChatMessageDto } from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { MessageActions } from "../../common/message-actions";
import { Badge } from "../../ui/badge";
import { EmojiPicker } from "../../ui/emoji-picker";
import {
  FloatingMenu,
  menuPositionFromTrigger,
  type FloatingMenuItem,
} from "../../ui/floating-menu";

export interface ChatMessageActionsProps {
  message: ChatMessageDto;
  isOwner: boolean;
  copied: boolean;
  onReply: (message: ChatMessageDto) => void;
  onCopy: (message: ChatMessageDto) => void;
  onToggleReaction: (messageId: number, emoji: string) => void;
  onDeleteMessage: (messageId: number) => void;
}

export function ChatMessageActions({
  message,
  isOwner,
  copied,
  onReply,
  onCopy,
  onToggleReaction,
  onDeleteMessage,
}: ChatMessageActionsProps) {
  const { t } = useI18n();
  const [emojiPosition, setEmojiPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const openEmojiPicker = (event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setEmojiPosition({
      x: Math.max(8, rect.left - 190),
      y: rect.bottom + 6,
    });
  };

  const openMoreMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    setMenuPosition(menuPositionFromTrigger(event.currentTarget));
  };

  const menuItems: FloatingMenuItem[] = [
    {
      id: "copy",
      label: copied ? t("Copied") : t("Copy"),
      icon: Copy,
      testId: "message-menu-copy",
    },
    {
      id: "reply",
      label: t("Reply"),
      icon: Reply,
      testId: "message-menu-reply",
    },
    {
      id: "delete",
      label: t("Delete message"),
      icon: Trash2,
      danger: true,
      disabled: message.status === "streaming",
      testId: "message-menu-delete",
    },
  ];

  const actionItems = isOwner
    ? [
        {
          id: "reply",
          label: t("Reply"),
          icon: Reply,
          onClick: () => onReply(message),
        },
        {
          id: "more",
          label: t("More options"),
          icon: MoreHorizontal,
          onClick: openMoreMenu,
        },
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
        {
          id: "more",
          label: t("More options"),
          icon: MoreHorizontal,
          onClick: openMoreMenu,
        },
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
      <FloatingMenu
        position={menuPosition}
        testId="message-more-menu"
        items={menuItems}
        onClose={() => setMenuPosition(null)}
        onSelect={(id) => {
          setMenuPosition(null);
          if (id === "copy") onCopy(message);
          else if (id === "reply") onReply(message);
          else if (id === "delete") onDeleteMessage(message.id);
        }}
      />
    </>
  );
}
