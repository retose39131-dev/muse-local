import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  type MemoryCategory,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

export interface MemoryCreateFormProps {
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  busy: boolean;
  onContentChange: (value: string) => void;
  onCategoryChange: (value: MemoryCategory) => void;
  onPinnedChange: (value: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}

/** Presentational Memory creation form. */
export function MemoryCreateForm({
  content,
  category,
  pinned,
  busy,
  onContentChange,
  onCategoryChange,
  onPinnedChange,
  onSubmit,
}: MemoryCreateFormProps) {
  const { t } = useI18n();
  return (
    <Card asChild variant="grouped" className="p-4">
      <form
        data-testid="memory-create-form"
        onSubmit={(event) => void onSubmit(event)}
      >
        <div className="flex items-center gap-2">
          <Plus aria-hidden="true" className="size-3.5 text-text-tertiary" />
          <h2 className="text-subheadline-emphasized text-text-primary">
            {t("Add a memory")}
          </h2>
        </div>
        <FieldGroup className="mt-3 gap-3">
          <Field>
            <FieldLabel htmlFor="memory-create-content" className="sr-only">
              {t("New memory content")}
            </FieldLabel>
            <Textarea
              id="memory-create-content"
              data-testid="memory-create-content"
              rows={2}
              value={content}
              onChange={(event) => onContentChange(event.target.value)}
              placeholder={t(
                "e.g. Owner prefers concise answers with concrete next steps.",
              )}
              className="muse-scrollbar resize-none text-subheadline"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              data-testid="memory-create-category"
              aria-label={t("New memory category")}
              variant="outline"
              value={category}
              onChange={(event) =>
                onCategoryChange(event.target.value as MemoryCategory)
              }
              className="h-9 w-auto min-w-[132px] rounded-12 text-footnote"
            >
              {MEMORY_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {t(MEMORY_CATEGORY_LABELS[item])}
                </option>
              ))}
            </Select>
            <Field orientation="horizontal" className="gap-1.5">
              <Checkbox
                id="memory-create-pinned"
                testId="memory-create-pinned"
                checked={pinned}
                onCheckedChange={onPinnedChange}
                ariaLabel={t("Pin to core profile")}
              />
              <FieldLabel
                htmlFor="memory-create-pinned"
                className="cursor-pointer text-caption-1 font-normal text-text-secondary"
              >
                {t("Pin to core profile")}
              </FieldLabel>
            </Field>
            <Button
              type="submit"
              size="sm"
              data-testid="memory-create-submit"
              disabled={busy}
              className="ml-auto"
            >
              {t("Add memory")}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Card>
  );
}
