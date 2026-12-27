import { Fragment, type ReactNode } from "react";
import type { Block } from "../../../lib/markdown/parse";
import { cn } from "../../../lib/utils";
import { Checkbox } from "../checkbox";
import { Separator } from "../separator";
import { CodeFence } from "./code-fence";
import { renderInline } from "./inline";
import { MarkdownTable } from "./table-block";

const HEADING_CLASS: Record<number, string> = {
  1: "text-title-2-medium",
  2: "text-title-3-emphasized",
  3: "text-subheadline-medium",
  4: "text-footnote-medium",
  5: "text-footnote-medium",
  6: "text-caption-1 uppercase tracking-wide",
};

export function renderBlocks(
  blocks: Block[],
  keyPrefix: string,
  trailing?: ReactNode,
): ReactNode[] {
  return blocks.map((block, blockIndex) =>
    renderBlock(
      block,
      `${keyPrefix}-${blockIndex}`,
      blockIndex === blocks.length - 1 ? trailing : undefined,
    ),
  );
}

function renderBlock(
  block: Block,
  key: string,
  trailing?: ReactNode,
): ReactNode {
  switch (block.kind) {
    case "paragraph":
      return (
        <p
          key={key}
          data-testid="markdown-paragraph"
          className="whitespace-pre-wrap break-words text-response text-inherit"
        >
          {renderInline(block.text, `${key}-inline`, trailing)}
        </p>
      );
    case "heading": {
      const Tag = `h${Math.min(6, Math.max(1, block.level))}` as
        | "h1"
        | "h2"
        | "h3"
        | "h4"
        | "h5"
        | "h6";
      return (
        <Tag
          key={key}
          className={cn(
            "break-words text-inherit",
            HEADING_CLASS[block.level] ?? HEADING_CLASS[3],
          )}
        >
          {renderInline(block.text, `${key}-inline`, trailing)}
        </Tag>
      );
    }
    case "code":
      return (
        <Fragment key={key}>
          <CodeFence code={block.code} language={block.language} />
          {trailing}
        </Fragment>
      );
    case "hr":
      return (
        <Fragment key={key}>
          <Separator />
          {trailing}
        </Fragment>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          data-testid="markdown-blockquote"
          className="border-l-[3px] border-fill-divider pl-3 text-text-secondary"
        >
          {renderBlocks(block.blocks, `${key}-quote`, trailing)}
        </blockquote>
      );
    case "table":
      return (
        <MarkdownTable
          key={key}
          block={block}
          blockKey={key}
          trailing={trailing}
        />
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          key={key}
          className={cn(
            "flex flex-col gap-1 pl-5 text-response text-inherit",
            block.ordered ? "list-decimal" : "list-disc",
          )}
          {...(block.ordered && block.start !== 1
            ? { start: block.start }
            : {})}
        >
          {block.items.map((item, itemIndex) => {
            const isLastItem = itemIndex === block.items.length - 1;
            const itemTrailing = isLastItem ? trailing : undefined;
            const inlineTrailing =
              isLastItem && item.children.length === 0
                ? itemTrailing
                : undefined;
            return (
              <li
                key={itemIndex}
                data-testid="markdown-list-item"
                data-task={item.task ? (item.checked ? "true" : "false") : undefined}
                className={cn(
                  "break-words",
                  item.task
                    ? "flex list-none items-start gap-2"
                    : "marker:text-text-tertiary",
                )}
              >
                {item.task ? (
                  <Checkbox
                    checked={Boolean(item.checked)}
                    disabled
                    ariaLabel={item.text}
                    className="mt-0.5 size-4"
                  />
                ) : null}
                <span className="min-w-0">
                  {renderInline(item.text, `${key}-li-${itemIndex}`, inlineTrailing)}
                  {item.children.length > 0 ? (
                    <div className="mt-1 flex flex-col gap-1">
                      {renderBlocks(
                        item.children,
                        `${key}-li-${itemIndex}-child`,
                        isLastItem ? itemTrailing : undefined,
                      )}
                    </div>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ListTag>
      );
    }
  }
}

