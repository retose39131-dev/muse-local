import { z } from "zod";

const cellValueSchema = z
  .union([z.string(), z.number(), z.boolean()])
  .transform((value) => String(value));

export const comparisonTableCardSchema = z.object({
  type: z.literal("comparison_table"),
  title: z.string().trim().max(200).optional(),
  columns: z.array(z.string().trim().max(200)).min(1).max(12),
  rows: z
    .array(z.array(cellValueSchema).min(1).max(12))
    .min(1)
    .max(100),
});

export const checklistCardSchema = z.object({
  type: z.literal("checklist"),
  title: z.string().trim().max(200).optional(),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(500),
        detail: z.string().trim().max(4_000).optional(),
        done: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const progressCardSchema = z.object({
  type: z.literal("progress"),
  title: z.string().trim().min(1).max(200),
  progress: z.number().min(0).max(100),
  note: z.string().trim().max(1_000).optional(),
});

export const richCardSchema = z.discriminatedUnion("type", [
  comparisonTableCardSchema,
  checklistCardSchema,
  progressCardSchema,
]);

export type ComparisonTableCard = z.infer<typeof comparisonTableCardSchema>;
export type ChecklistCard = z.infer<typeof checklistCardSchema>;
export type ProgressCard = z.infer<typeof progressCardSchema>;
export type RichCard = z.infer<typeof richCardSchema>;

export type RichMessageSegment =
  | { kind: "text"; text: string }
  | { kind: "card"; card: RichCard };

const CARD_FENCE = /```muse-card[ \t]*\r?\n([\s\S]*?)```/g;

const TYPE_ALIASES: Record<string, RichCard["type"]> = {
  comparison_table: "comparison_table",
  "comparison-table": "comparison_table",
  comparison: "comparison_table",
  table: "comparison_table",
  checklist: "checklist",
  "step-checklist": "checklist",
  steps: "checklist",
  progress: "progress",
  goal_progress: "progress",
  "goal-progress": "progress",
  progress_card: "progress",
};

function normalizeCardInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const record = { ...(raw as Record<string, unknown>) };
  if (typeof record.type === "string") {
    const alias = TYPE_ALIASES[record.type.trim().toLowerCase()];
    if (alias) record.type = alias;
  }
  return record;
}

export function parseRichCard(raw: unknown): RichCard | null {
  const parsed = richCardSchema.safeParse(normalizeCardInput(raw));
  return parsed.success ? parsed.data : null;
}

/**
 * Splits assistant Markdown into plain text and structured rich card blocks.
 * Malformed or still-streaming blocks stay as text so the transcript never
 * loses content or flashes an error while tokens arrive.
 */
export function parseRichMessage(content: string): RichMessageSegment[] {
  const segments: RichMessageSegment[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const previous = segments[segments.length - 1];
    if (previous && previous.kind === "text") {
      previous.text += text;
    } else {
      segments.push({ kind: "text", text });
    }
  };

  let cursor = 0;
  CARD_FENCE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CARD_FENCE.exec(content)) !== null) {
    const before = content.slice(cursor, match.index);
    pushText(before);
    const block = match[1] ?? "";
    let card: RichCard | null = null;
    try {
      card = parseRichCard(JSON.parse(block));
    } catch {
      card = null;
    }
    if (card) {
      segments.push({ kind: "card", card });
    } else {
      pushText(match[0]);
    }
    cursor = match.index + match[0].length;
  }
  pushText(content.slice(cursor));
  return segments;
}

export function extractRichCards(content: string): RichCard[] {
  return parseRichMessage(content).flatMap((segment) =>
    segment.kind === "card" ? [segment.card] : [],
  );
}
