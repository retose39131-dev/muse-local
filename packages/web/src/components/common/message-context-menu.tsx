import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Copy, Globe, Plus, Reply, Share, Trash2 } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { IconButton } from "../ui/icon-button";

export const MESSAGE_CONTEXT_MENU_WIDTH = 248;

export const QUICK_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
] as const;

const EXTRA_REACTION_EMOJIS = [
  "🎉",
  "🤔",
  "👀",
  "🔥",
  "👏",
  "💯",
  "🙌",
  "✨",
  "🤯",
  "😅",
  "🥳",
  "🫶",
] as const;

export interface MessageContextMenuProps {
  position: { x: number; y: number } | null;
  triggerRef?: RefObject<HTMLElement | null>;
  timestampLabel: string;
  activeReactions: readonly string[];
  copied: boolean;
  canDelete: boolean;
  showViewSources: boolean;
  onToggleReaction: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onShare?: () => void;
  onViewSources?: () => void;
  onDelete: () => void;
  onClose: () => void;
  testId?: string;
}

interface MenuActionSpec {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  testId: string;
  onSelect: () => void;
}

function ReactionButton({
  emoji,
  active,
  compact = false,
  onSelect,
}: {
  emoji: string;
  active: boolean;
  compact?: boolean;
  onSelect: (emoji: string) => void;
}) {
  return (
    <button
      type="button"
      aria-label={emoji}
      aria-pressed={active}
      title={emoji}
      onClick={() => onSelect(emoji)}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-full leading-none transition-colors duration-150 hover:bg-fill-secondary-elevated focus-visible:bg-fill-secondary-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        compact ? "text-[17px]" : "text-[18px]",
        active && "bg-fill-secondary-elevated ring-1 ring-accent/50",
      )}
    >
      {emoji}
    </button>
  );
}

/**
 * Pure presentational Cloud Muse message context menu built on Radix
 * DropdownMenu primitives (opened by right-clicking a chat bubble or clicking
 * the More options trigger): timestamp header, quick emoji reaction bar with
 * '+' expansion, Reply, Copy, Share page, View sources, and Delete message.
 */
export function MessageContextMenu({
  position,
  triggerRef,
  timestampLabel,
  activeReactions,
  copied,
  canDelete,
  showViewSources,
  onToggleReaction,
  onReply,
  onCopy,
  onShare,
  onViewSources,
  onDelete,
  onClose,
  testId = "message-more-menu",
}: MessageContextMenuProps) {
  const { t } = useI18n();
  const [showMoreEmojis, setShowMoreEmojis] = useState(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const open = position !== null;

  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    restoreFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);

  useEffect(() => {
    if (!open) setShowMoreEmojis(false);
  }, [open]);

  if (!position) return null;

  const activeSet = new Set(activeReactions);
  const handleSelectReaction = (emoji: string) => {
    onClose();
    onToggleReaction(emoji);
  };

  const primaryActions: MenuActionSpec[] = [
    {
      id: "reply",
      label: t("Reply"),
      icon: Reply,
      testId: "message-menu-reply",
      onSelect: onReply,
    },
    {
      id: "copy",
      label: copied ? t("Copied") : t("Copy"),
      icon: copied ? Check : Copy,
      testId: "message-menu-copy",
      onSelect: onCopy,
    },
  ];
  if (onShare) {
    primaryActions.push({
      id: "share",
      label: t("Share page"),
      icon: Share,
      testId: "message-menu-share",
      onSelect: onShare,
    });
  }
  if (showViewSources && onViewSources) {
    primaryActions.push({
      id: "sources",
      label: t("View sources"),
      icon: Globe,
      testId: "message-menu-sources",
      onSelect: onViewSources,
    });
  }

  const itemClass =
    "flex h-9 w-full items-center gap-2.5 rounded-12 px-2.5 py-1.5 text-left text-body-muse text-text-primary outline-none transition-colors duration-150 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-fill-secondary-elevated [&_svg]:size-4 [&_svg]:shrink-0";

  const triggerAnchor = (
    <DropdownMenu.Trigger asChild>
      <span
        aria-hidden="true"
        tabIndex={-1}
        style={{
          position: "fixed",
          left: position.x,
          top: position.y,
          width: 0,
          height: 0,
          pointerEvents: "none",
        }}
      />
    </DropdownMenu.Trigger>
  );

  return (
    <DropdownMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      modal={false}
    >
      {typeof document !== "undefined"
        ? createPortal(triggerAnchor, document.body)
        : triggerAnchor}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-testid={testId}
          aria-label={t("More options")}
          align="start"
          side="bottom"
          sideOffset={0}
          collisionPadding={8}
          style={{ width: MESSAGE_CONTEXT_MENU_WIDTH }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = restoreFocusRef.current;
            if (previous && previous.isConnected) {
              previous.focus({ preventScroll: true });
            }
          }}
          onPointerDownOutside={(event) => {
            const target = event.target as Node | null;
            if (target && triggerRef?.current?.contains(target)) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className="muse-backdrop-in flex flex-col rounded-[20px] bg-fill-blur-thick p-1.5 text-text-primary shadow-elevation-3 outline-none backdrop-blur-[36px]"
        >
          {timestampLabel ? (
            <DropdownMenu.Label
              data-testid="message-context-timestamp"
              className="px-2.5 pb-1.5 pt-1 text-caption-1 font-normal text-text-tertiary"
            >
              {timestampLabel}
            </DropdownMenu.Label>
          ) : null}

          <div
            role="group"
            aria-label={t("Reactions")}
            className="flex flex-col gap-1 px-1 pb-1.5"
          >
            <div className="flex items-center justify-between gap-0.5">
              {QUICK_REACTION_EMOJIS.map((emoji) => (
                <ReactionButton
                  key={emoji}
                  emoji={emoji}
                  active={activeSet.has(emoji)}
                  onSelect={handleSelectReaction}
                />
              ))}
              <IconButton
                icon={Plus}
                size={32}
                variant="filled"
                label={t("More reactions")}
                testId="message-menu-more-reactions"
                aria-expanded={showMoreEmojis}
                onClick={() => setShowMoreEmojis((prev) => !prev)}
                className={cn(showMoreEmojis && "ring-1 ring-accent/40")}
              />
            </div>

            {showMoreEmojis ? (
              <div
                data-testid="message-menu-extra-reactions"
                className="grid grid-cols-6 gap-0.5 pt-0.5"
              >
                {EXTRA_REACTION_EMOJIS.map((emoji) => (
                  <ReactionButton
                    key={emoji}
                    emoji={emoji}
                    active={activeSet.has(emoji)}
                    compact
                    onSelect={handleSelectReaction}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <DropdownMenu.Separator className="my-1 h-px bg-fill-divider" />

          <DropdownMenu.Group className="flex flex-col gap-0.5">
            {primaryActions.map((action) => {
              const Icon = action.icon;
              return (
                <DropdownMenu.Item
                  key={action.id}
                  asChild
                  onSelect={() => action.onSelect()}
                  className={itemClass}
                >
                  <button type="button" data-testid={action.testId}>
                    <Icon aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {action.label}
                    </span>
                  </button>
                </DropdownMenu.Item>
              );
            })}
          </DropdownMenu.Group>

          <DropdownMenu.Separator className="my-1 h-px bg-fill-divider" />

          <DropdownMenu.Group>
            <DropdownMenu.Item
              asChild
              disabled={!canDelete}
              onSelect={() => {
                if (!canDelete) return;
                onDelete();
              }}
              className={cn(
                itemClass,
                "text-text-destructive data-[highlighted]:bg-[color-mix(in_srgb,var(--text-destructive)_8%,transparent)]",
              )}
            >
              <button
                type="button"
                data-testid="message-menu-delete"
                disabled={!canDelete}
              >
                <Trash2 aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {t("Delete message")}
                </span>
              </button>
            </DropdownMenu.Item>
          </DropdownMenu.Group>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
