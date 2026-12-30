import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  type MemoryCategory,
  type MemoryDto,
} from "@muse/shared";
import { localeCode, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel } from "../ui/form-field";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

const CATEGORY_TONES: Record<MemoryCategory, BadgeTone> = {
  preference: "accent",
  fact: "neutral",
  contact: "success",
  goal: "warning",
  rule: "danger",
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

export interface MemoryCardProps {
  memory: MemoryDto;
  editing: boolean;
  busy: boolean;
  editContent: string;
  editCategory: MemoryCategory;
  editPinned: boolean;
  onEditContentChange: (value: string) => void;
  onEditCategoryChange: (value: MemoryCategory) => void;
  onEditPinnedChange: (value: boolean) => void;
  onSaveEdit: (memoryId: number) => void | Promise<void>;
  onCancelEdit: () => void;
  onTogglePin: (memory: MemoryDto) => void | Promise<void>;
  onBeginEdit: (memory: MemoryDto) => void;
  onDelete: (memory: MemoryDto) => void | Promise<void>;
}

/** Presentational Memory entry card with inline edit mode. */
export function MemoryCard({
  memory,
  editing,
  busy,
  editContent,
  editCategory,
  editPinned,
  onEditContentChange,
  onEditCategoryChange,
  onEditPinnedChange,
  onSaveEdit,
  onCancelEdit,
  onTogglePin,
  onBeginEdit,
  onDelete,
}: MemoryCardProps) {
  const { t } = useI18n();
  return (
    <Card
      asChild
      variant="grouped"
      className={cn(
        "p-3.5 transition",
        memory.pinned && "ring-1 ring-inset ring-accent/40",
      )}
    >
      <article
        data-testid="memory-card"
        data-memory-id={memory.id}
        data-category={memory.category}
        data-pinned={memory.pinned ? "true" : "false"}
      >
        {editing ? (
          <div data-testid="memory-edit-form">
            <Textarea
              data-testid="memory-edit-content"
              aria-label={t("Edit memory content")}
              rows={2}
              value={editContent}
              onChange={(event) => onEditContentChange(event.target.value)}
              className="muse-scrollbar resize-none text-subheadline"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Select
                data-testid="memory-edit-category"
                aria-label={t("Edit memory category")}
                variant="outline"
                value={editCategory}
                onChange={(event) =>
                  onEditCategoryChange(event.target.value as MemoryCategory)
                }
                className="h-8 w-auto min-w-[120px] rounded-8 text-footnote"
              >
                {MEMORY_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {t(MEMORY_CATEGORY_LABELS[category])}
                  </option>
                ))}
              </Select>
              <Field orientation="horizontal" className="gap-1.5">
                <Checkbox
                  id="memory-edit-pinned"
                  testId="memory-edit-pinned"
                  checked={editPinned}
                  onCheckedChange={onEditPinnedChange}
                  ariaLabel={t("Pinned")}
                />
                <FieldLabel
                  htmlFor="memory-edit-pinned"
                  className="cursor-pointer text-caption-1 font-normal text-text-secondary"
                >
                  {t("Pinned")}
                </FieldLabel>
              </Field>
              <div className="ml-auto flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  data-testid="memory-edit-save"
                  disabled={busy}
                  onClick={() => void onSaveEdit(memory.id)}
                >
                  {t("Save")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onCancelEdit}
                >
                  {t("Cancel")}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start gap-2">
              <Badge tone={CATEGORY_TONES[memory.category]} framed>
                {t(MEMORY_CATEGORY_LABELS[memory.category])}
              </Badge>
              {memory.pinned ? (
                <Badge tone="accent" framed>
                  <Pin />
                  {t("Core profile")}
                </Badge>
              ) : null}
              <div className="ml-auto flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-testid="memory-pin"
                  aria-label={t(memory.pinned ? "Unpin memory" : "Pin memory")}
                  title={t(memory.pinned ? "Unpin memory" : "Pin memory")}
                  disabled={busy}
                  onClick={() => void onTogglePin(memory)}
                >
                  {memory.pinned ? <PinOff /> : <Pin />}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-testid="memory-edit"
                  aria-label={t("Edit memory")}
                  disabled={busy}
                  onClick={() => onBeginEdit(memory)}
                >
                  <Pencil />
                </Button>
                <Button
                  type="button"
                  variant="ghost-destructive"
                  size="icon-sm"
                  data-testid="memory-delete"
                  aria-label={t("Forget memory permanently")}
                  title={t("Forget memory permanently")}
                  disabled={busy}
                  onClick={() => void onDelete(memory)}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
            <p
              data-testid="memory-content"
              className="mt-2 whitespace-pre-wrap break-words text-subheadline text-text-primary"
            >
              {memory.content}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-2 text-text-tertiary">
              <span>
                {memory.sourceThreadId
                  ? `${t("Thread")} ${memory.sourceThreadId}`
                  : t("Added manually")}
              </span>
              <span>
                {t("Updated")} {formatTimestamp(memory.updatedAt)}
              </span>
            </div>
          </>
        )}
      </article>
    </Card>
  );
}
