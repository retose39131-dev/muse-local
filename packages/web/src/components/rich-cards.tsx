import {
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
} from "lucide-react";
import {
  parseRichMessage,
  type ChecklistCard,
  type ComparisonTableCard,
  type ProgressCard,
  type RichCard,
} from "@muse/shared";
import { cn } from "../lib/utils";

function ComparisonTableView({ card }: { card: ComparisonTableCard }) {
  return (
    <section
      data-testid="rich-card"
      data-card-type="comparison_table"
      className="w-full max-w-full overflow-hidden rounded-2xl border border-zinc-200/80 bg-white/80 p-3.5 shadow-sm dark:border-white/[0.08] dark:bg-white/[0.035]"
    >
      {card.title ? (
        <h4 className="mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          <span className="inline-flex size-5 items-center justify-center rounded-md bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
            <Check className="size-3" />
          </span>
          {card.title}
        </h4>
      ) : null}
      <div className="muse-scrollbar max-w-full overflow-x-auto rounded-xl border border-zinc-100 dark:border-white/[0.06]">
        <table className="w-full min-w-[320px] border-collapse text-left text-[12px] leading-5">
          <thead className="bg-zinc-50/90 dark:bg-white/[0.04]">
            <tr>
              {card.columns.map((column, columnIndex) => (
                <th
                  key={`${column}-${columnIndex}`}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
            {card.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="align-top">
                {card.columns.map((_, columnIndex) => (
                  <td
                    key={columnIndex}
                    className="break-words px-3 py-2 text-zinc-700 first:font-medium first:text-zinc-900 dark:text-zinc-300 dark:first:text-zinc-100"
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

function ChecklistItemRow({ item, index }: { item: ChecklistCard["items"][number]; index: number }) {
  const statusIcon = item.done ? (
    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
  ) : (
    <Circle className="size-4 shrink-0 text-zinc-300 dark:text-zinc-600" />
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
            item.done
              ? "text-zinc-400 line-through dark:text-zinc-500"
              : "text-zinc-700 dark:text-zinc-200",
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
        className="group rounded-xl border border-transparent px-1 transition open:border-zinc-100 open:bg-zinc-50/70 dark:open:border-white/[0.06] dark:open:bg-white/[0.02]"
      >
        <summary className="flex cursor-pointer list-none items-start gap-2.5 py-1.5 text-[13px] leading-5 [&::-webkit-details-marker]:hidden">
          {statusIcon}
          <span
            className={cn(
              "min-w-0 flex-1 break-words",
              item.done
                ? "text-zinc-400 line-through dark:text-zinc-500"
                : "text-zinc-700 dark:text-zinc-200",
            )}
          >
            {index + 1}. {item.label}
          </span>
          <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-zinc-400 transition group-open:rotate-180" />
        </summary>
        <p className="mb-2 ml-6 whitespace-pre-wrap break-words text-[12px] leading-5 text-zinc-500 dark:text-zinc-400">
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
      className="w-full max-w-full rounded-2xl border border-zinc-200/80 bg-white/80 p-3.5 shadow-sm dark:border-white/[0.08] dark:bg-white/[0.035]"
    >
      {card.title ? (
        <h4 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          <span className="inline-flex size-5 items-center justify-center rounded-md bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
            <CheckCircle2 className="size-3" />
          </span>
          {card.title}
        </h4>
      ) : null}
      <ul className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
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
      className="w-full max-w-full rounded-2xl border border-zinc-200/80 bg-white/80 p-3.5 shadow-sm dark:border-white/[0.08] dark:bg-white/[0.035]"
    >
      <div className="flex items-center gap-2">
        <h4 className="min-w-0 flex-1 break-words text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          {card.title}
        </h4>
        <span
          data-testid="rich-card-progress-value"
          className="font-mono text-[11.5px] font-medium text-violet-600 dark:text-violet-300"
        >
          {progress}%
        </span>
      </div>
      <div
        role="progressbar"
        data-testid="rich-card-progress"
        aria-label={card.title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.08]"
      >
        <div
          style={{ width: `${progress}%` }}
          className="h-full rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400 transition-all duration-500"
        />
      </div>
      {card.note ? (
        <p className="mt-2 break-words text-[11.5px] leading-4 text-zinc-500 dark:text-zinc-400">
          {card.note}
        </p>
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
}: {
  content: string;
  streaming?: boolean;
}) {
  const segments = parseRichMessage(content);
  const cursor = streaming ? (
    <span
      aria-hidden="true"
      className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse-soft rounded-sm bg-violet-400"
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
          <p key={`text-${index}`} className="whitespace-pre-wrap break-words">
            {text}
            {streaming && index === segments.length - 1 ? cursor : null}
          </p>
        );
      })}
      {segments.length === 0 && streaming ? <p>{cursor}</p> : null}
    </div>
  );
}
