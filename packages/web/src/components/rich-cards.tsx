import { Check, CheckCircle2, ChevronDown, Circle } from "lucide-react";
import {
  parseRichMessage,
  type ChecklistCard,
  type ComparisonTableCard,
  type ProgressCard,
  type RichCard,
} from "@muse/shared";
import { cn } from "../lib/utils";
import { parseSlashStatusMessage } from "../lib/slash-status";
import { SlashStatusCard } from "./common/slash-status-card";
import { MarkdownContent } from "./ui/markdown-content";
import { Progress } from "./ui/progress";

function ComparisonTableView({ card }: { card: ComparisonTableCard }) {
  return (
    <section
      data-testid="rich-card"
      data-card-type="comparison_table"
      className="w-full max-w-full overflow-hidden rounded-2xl border border-fill-divider bg-fill-primary p-3.5 shadow-sm"
    >
      {card.title ? (
        <h4 className="mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-text-primary">
          <span className="inline-flex size-5 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Check className="size-3" />
          </span>
          {card.title}
        </h4>
      ) : null}
      <div className="muse-scrollbar max-w-full overflow-x-auto rounded-xl border border-fill-divider">
        <table className="w-full min-w-[320px] border-collapse text-left text-[12px] leading-5">
          <thead className="bg-fill-secondary">
            <tr>
              {card.columns.map((column, columnIndex) => (
                <th
                  key={`${column}-${columnIndex}`}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-fill-divider">
            {card.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="align-top">
                {card.columns.map((_, columnIndex) => (
                  <td
                    key={columnIndex}
                    className="break-words px-3 py-2 text-text-secondary first:font-medium first:text-text-primary"
                  >
                    {row[columnIndex] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ChecklistItemRow({
  item,
  index,
}: {
  item: ChecklistCard["items"][number];
  index: number;
}) {
  const statusIcon = item.done ? (
    <CheckCircle2 className="size-4 shrink-0 text-text-success" />
  ) : (
    <Circle className="size-4 shrink-0 text-text-secondary" />
  );

  if (!item.detail) {
    return (
      <li
        data-testid="rich-card-checklist-item"
        data-done={item.done ? "true" : "false"}
        className="flex items-start gap-2.5 py-2 text-[13px] leading-5"
      >
        {statusIcon}
        <span
          className={cn(
            "break-words",
            item.done ? "text-text-tertiary line-through" : "text-text-secondary",
          )}
        >
          {index + 1}. {item.label}
        </span>
      </li>
    );
  }

  return (
    <li
      data-testid="rich-card-checklist-item"
      data-done={item.done ? "true" : "false"}
      className="py-1.5"
    >
      <details
        data-testid="rich-card-checklist-details"
        className="group rounded-xl border border-transparent px-1 transition open:border-fill-divider open:bg-fill-secondary"
      >
        <summary className="flex cursor-pointer list-none items-start gap-2.5 py-1.5 text-[13px] leading-5 [&::-webkit-details-marker]:hidden">
          {statusIcon}
          <span
            className={cn(
              "min-w-0 flex-1 break-words",
              item.done ? "text-text-tertiary line-through" : "text-text-secondary",
            )}
          >
            {index + 1}. {item.label}
          </span>
          <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-text-tertiary transition group-open:rotate-180" />
        </summary>
        <p className="mb-2 ml-6 whitespace-pre-wrap break-words text-[12px] leading-5 text-text-secondary">
          {item.detail}
        </p>
      </details>
    </li>
  );
}

function ChecklistView({ card }: { card: ChecklistCard }) {
  return (
    <section
      data-testid="rich-card"
      data-card-type="checklist"
      className="w-full max-w-full rounded-2xl border border-fill-divider bg-fill-primary p-3.5 shadow-sm"
    >
      {card.title ? (
        <h4 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-text-primary">
          <span className="inline-flex size-5 items-center justify-center rounded-md bg-status-success-tint text-text-success">
            <CheckCircle2 className="size-3" />
          </span>
          {card.title}
        </h4>
      ) : null}
      <ul className="divide-y divide-fill-divider">
        {card.items.map((item, index) => (
          <ChecklistItemRow key={`${item.label}-${index}`} item={item} index={index} />
        ))}
      </ul>
    </section>
  );
}

function ProgressView({ card }: { card: ProgressCard }) {
  const progress = Math.round(card.progress);
  return (
    <section
      data-testid="rich-card"
      data-card-type="progress"
      className="w-full max-w-full rounded-2xl border border-fill-divider bg-fill-primary p-3.5 shadow-sm"
    >
      <div className="flex items-center gap-2">
        <h4 className="min-w-0 flex-1 break-words text-[12.5px] font-semibold text-text-primary">
          {card.title}
        </h4>
        <span
          data-testid="rich-card-progress-value"
          className="font-mono text-[11.5px] font-medium text-accent"
        >
          {progress}%
        </span>
      </div>
      <Progress
        value={progress}
        label={card.title}
        testId="rich-card-progress"
        className="mt-2.5"
      />
      {card.note ? (
        <p className="mt-2 break-words text-[11.5px] leading-4 text-text-secondary">{card.note}</p>
      ) : null}
    </section>
  );
}

export function RichCardView({ card }: { card: RichCard }) {
  switch (card.type) {
    case "comparison_table":
      return <ComparisonTableView card={card} />;
    case "checklist":
      return <ChecklistView card={card} />;
    case "progress":
      return <ProgressView card={card} />;
  }
}

export function RichMessageContent({
  content,
  streaming = false,
  allowStatusCard = false,
}: {
  content: string;
  streaming?: boolean;
  allowStatusCard?: boolean;
}) {
  if (!streaming && allowStatusCard) {
    const statusCard = parseSlashStatusMessage(content);
    if (statusCard) {
      return <SlashStatusCard status={statusCard} />;
    }
  }
  const segments = parseRichMessage(content);
  const cursor = streaming ? (
    <span
      data-testid="streaming-cursor"
      aria-hidden="true"
      className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse-soft rounded-sm bg-accent"
    />
  ) : null;

  return (
    <div className="flex flex-col gap-2.5">
      {segments.map((segment, index) => {
        if (segment.kind === "card") {
          return <RichCardView key={`card-${index}`} card={segment.card} />;
        }
        const text = segment.text.replace(/^\n+|\n+$/g, (match) =>
          index === 0 || index === segments.length - 1 ? "" : match,
        );
        if (!text) return null;
        return (
          <MarkdownContent
            key={`text-${index}`}
            content={text}
            trailing={streaming && index === segments.length - 1 ? cursor : undefined}
          />
        );
      })}
      {segments.length === 0 && streaming ? <p>{cursor}</p> : null}
    </div>
  );
}
