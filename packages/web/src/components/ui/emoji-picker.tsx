import { AnchoredPopover } from "./anchored-popover";

export const EMOJI_CHOICES = ["👍", "❤️", "😂", "🎉", "🤔", "👀", "🔥", "😢"] as const;

export interface EmojiPickerProps {
  position: { x: number; y: number } | null;
  onSelect: (emoji: string) => void;
  onClose: () => void;
  testId?: string;
  ariaLabel?: string;
}

/**
 * Compact frosted emoji picker for message reactions. Positioning and
 * dismissal are purely presentational; the caller owns the selected emoji.
 */
export function EmojiPicker({
  position,
  onSelect,
  onClose,
  testId = "emoji-picker",
  ariaLabel = "Reactions",
}: EmojiPickerProps) {
  return (
    <AnchoredPopover
      position={position}
      width={228}
      height={72}
      onClose={onClose}
      testId={testId}
      role="dialog"
      ariaLabel={ariaLabel}
      className="flex flex-wrap items-center gap-0.5 rounded-16 p-1.5"
    >
      {EMOJI_CHOICES.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={emoji}
          title={emoji}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(emoji);
          }}
          className="inline-flex size-8 items-center justify-center rounded-full text-[17px] leading-none transition-colors duration-150 hover:bg-fill-secondary-elevated"
        >
          {emoji}
        </button>
      ))}
    </AnchoredPopover>
  );
}
