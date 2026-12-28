import type { RefObject } from "react";
import { Heading1, Heading2, Heading3, ListTree } from "lucide-react";
import type { MarkdownHeadingItem } from "../../lib/markdown-outline";
import { cn } from "../../lib/utils";
import { AnchoredPopover } from "../ui/anchored-popover";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";

export const DOCUMENT_OUTLINE_POPOVER_WIDTH = 300;

const HEADING_ICONS = {
  1: Heading1,
  2: Heading2,
  3: Heading3,
} as const;

const LEVEL_INDENT_CLASSES = {
  1: "pl-2",
  2: "pl-5",
  3: "pl-8",
} as const;

export interface DocumentOutlinePopoverProps {
  position: { x: number; y: number } | null;
  triggerRef?: RefObject<HTMLElement | null>;
  headings: MarkdownHeadingItem[];
  title: string;
  emptyTitle: string;
  emptyDescription: string;
  activeHeadingId?: string | null;
  onSelectHeading: (heading: MarkdownHeadingItem) => void;
  onClose: () => void;
}

/**
 * Presentational document outline popover anchored to the editor header toggle.
 * Data and heading navigation are owned by the caller.
 */
export function DocumentOutlinePopover({
  position,
  triggerRef,
  headings,
  title,
  emptyTitle,
  emptyDescription,
  activeHeadingId = null,
  onSelectHeading,
  onClose,
}: DocumentOutlinePopoverProps) {
  return (
    <AnchoredPopover
      position={position}
      triggerRef={triggerRef}
      width={DOCUMENT_OUTLINE_POPOVER_WIDTH}
      onClose={onClose}
      testId="document-outline-popover"
      role="dialog"
      ariaLabel={title}
      className="flex flex-col gap-1 rounded-16 p-2"
    >
      <div className="flex items-center gap-2 px-2 pb-1 pt-1.5 text-footnote-medium text-text-secondary">
        <ListTree className="size-4" aria-hidden />
        <span>{title}</span>
      </div>
      {headings.length === 0 ? (
        <EmptyState
          testId="document-outline-empty"
          icon={ListTree}
          title={emptyTitle}
          description={emptyDescription}
          className="px-2 py-6"
        />
      ) : (
        <div className="muse-scrollbar flex max-h-[360px] flex-col gap-0.5 overflow-y-auto">
          {headings.map((heading) => {
            const Icon = HEADING_ICONS[heading.level];
            const active = heading.id === activeHeadingId;
            return (
              <Button
                key={heading.id}
                type="button"
                variant="ghost"
                size="sm"
                data-testid="document-outline-item"
                data-level={heading.level}
                data-heading-id={heading.id}
                data-active={active ? "true" : undefined}
                aria-current={active ? "location" : undefined}
                className={cn(
                  "h-auto min-h-8 w-full justify-start gap-2 whitespace-normal py-1.5 text-left",
                  LEVEL_INDENT_CLASSES[heading.level],
                  active && "bg-fill-secondary-elevated text-text-primary",
                )}
                onClick={() => {
                  onSelectHeading(heading);
                  onClose();
                }}
              >
                <Icon data-icon="inline-start" />
                <span className="min-w-0 flex-1 truncate">{heading.text}</span>
              </Button>
            );
          })}
        </div>
      )}
    </AnchoredPopover>
  );
}
