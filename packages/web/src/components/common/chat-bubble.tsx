import { forwardRef, type MouseEventHandler, type ReactNode } from "react";
import { cn } from "../../lib/utils";

export type ChatBubbleRole = "owner" | "assistant";
export type BubbleGroupPosition = "single" | "first" | "middle" | "last";

export interface ChatBubbleProps {
  role: ChatBubbleRole;
  groupPosition?: BubbleGroupPosition;
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
  className?: string;
}

/**
 * Meta Muse chat bubble: assistant var(--chat-agent-bubble), owner var(--chat-user-bubble) with dark ink,
 * 22px corner radius tightening to 6px inside consecutive groups.
 */
export const ChatBubble = forwardRef<HTMLDivElement, ChatBubbleProps>(
  function ChatBubble(
    {
      role,
      groupPosition = "single",
      onContextMenu,
      children,
      className,
    },
    ref,
  ) {
    const isOwner = role === "owner";
    const tightenBottom =
      groupPosition === "first" || groupPosition === "middle";
    const tightenTop = groupPosition === "middle" || groupPosition === "last";
    return (
      <div
        ref={ref}
        data-testid="chat-bubble"
        data-role={role}
        data-group-position={groupPosition}
        onContextMenu={onContextMenu}
        className={cn(
          "muse-chat-bubble w-fit min-h-[44px] px-[15px] py-[11px] text-body-muse leading-6!",
          isOwner
            ? "max-w-[520px] self-end bg-chat-user-bubble text-chat-user-text"
            : "max-w-[720px] self-start bg-chat-agent-bubble text-chat-agent-text",
          className,
        )}
        style={{
          borderTopRightRadius: isOwner && tightenTop ? 6 : undefined,
          borderBottomRightRadius: isOwner && tightenBottom ? 6 : undefined,
          borderTopLeftRadius: !isOwner && tightenTop ? 6 : undefined,
          borderBottomLeftRadius: !isOwner && tightenBottom ? 6 : undefined,
        }}
      >
        {children}
      </div>
    );
  },
);
ChatBubble.displayName = "ChatBubble";
