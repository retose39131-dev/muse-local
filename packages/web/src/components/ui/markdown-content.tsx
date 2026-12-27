import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { parseMarkdownBlocks } from "../../lib/markdown/parse";
import { renderBlocks } from "./markdown/blocks";

export { parseMarkdownBlocks } from "../../lib/markdown/parse";
export type { Align, Block, ListItem } from "../../lib/markdown/parse";

export interface MarkdownContentProps {
  content: string;
  className?: string;
  testId?: string;
  /** Optional trailing node (for example a streaming cursor) appended to the last block. */
  trailing?: ReactNode;
}

export function MarkdownContent({
  content,
  className,
  testId = "markdown-content",
  trailing,
}: MarkdownContentProps) {
  const blocks = parseMarkdownBlocks(content);
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 break-words text-response text-inherit",
        className,
      )}
    >
      {renderBlocks(blocks, "md", trailing)}
    </div>
  );
}
