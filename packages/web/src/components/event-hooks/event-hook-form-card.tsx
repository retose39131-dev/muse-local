import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import {
  MAIN_THREAD_ID,
  type EventHookActionMode,
  type EventHookExtractMode,
  type ThreadDto,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { threadDisplayLabel } from "../../lib/thread-label";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export interface EventHookDraft {
  name: string;
  url: string;
  cronExpression: string;
  extractMode: EventHookExtractMode;
  itemsPath: string;
  idField: string;
  titleField: string;
  urlTemplate: string;
  regexMatch: string;
  actionMode: EventHookActionMode;
  instruction: string;
  threadId: string;
}

export interface EventHookFormCardProps {
  draft: EventHookDraft;
  onDraftChange: (patch: Partial<EventHookDraft>) => void;
  threadOptions: ThreadDto[];
  busy: string | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function EventHookFormCard({
  draft,
  onDraftChange,
  threadOptions,
  busy,
  onSubmit,
}: EventHookFormCardProps) {
  const { t } = useI18n();
  const creating = busy === "create";
  const isJsonItems = draft.extractMode === "json_items";
  const isJsonValue = draft.extractMode === "json_value";
  const isTextHash = draft.extractMode === "text_hash";

  return (
    <Card variant="grouped" asChild className="p-4">
      <form
        data-testid="event-hook-form"
        aria-busy={creating}
        onSubmit={onSubmit}
      >
        <FieldGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="event-hook-name-input">
                {t("Hook name")}
              </FieldLabel>
              <Input
                id="event-hook-name-input"
                data-testid="event-hook-name-input"
                value={draft.name}
                onChange={(e) => onDraftChange({ name: e.target.value })}
                placeholder={t("e.g. Release Feed Watch")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-hook-cron-input">
                {t("Cron")}
              </FieldLabel>
              <Input
                id="event-hook-cron-input"
                data-testid="event-hook-cron-input"
                value={draft.cronExpression}
                onChange={(e) => onDraftChange({ cronExpression: e.target.value })}
                placeholder="*/30 * * * *"
                className="font-mono"
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="event-hook-url-input">
              {t("Endpoint URL")}
            </FieldLabel>
            <Input
              id="event-hook-url-input"
              data-testid="event-hook-url-input"
              value={draft.url}
              onChange={(e) => onDraftChange({ url: e.target.value })}
              placeholder="https://api.example.com/feed.json"
              className="font-mono"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="event-hook-extract-mode">
                {t("Extractor mode")}
              </FieldLabel>
              <Select
                id="event-hook-extract-mode"
                data-testid="event-hook-extract-mode"
                value={draft.extractMode}
                onChange={(e) =>
                  onDraftChange({
                    extractMode: e.target.value as EventHookExtractMode,
                  })
                }
              >
                <option value="json_items">{t("JSON items")}</option>
                <option value="rss_atom">{t("RSS / Atom")}</option>
                <option value="json_value">{t("JSON value")}</option>
                <option value="text_hash">{t("Page text diff")}</option>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="event-hook-action-mode">
                {t("On new update")}
              </FieldLabel>
              <Select
                id="event-hook-action-mode"
                data-testid="event-hook-action-mode"
                value={draft.actionMode}
                onChange={(e) =>
                  onDraftChange({
                    actionMode: e.target.value as EventHookActionMode,
                  })
                }
              >
                <option value="run">{t("Start Agent Run")}</option>
                <option value="notify">{t("Direct Thread alert")}</option>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="event-hook-thread-select">
                {t("Target Thread")}
              </FieldLabel>
              <Select
                id="event-hook-thread-select"
                data-testid="event-hook-thread-select"
                value={draft.threadId}
                onChange={(e) => onDraftChange({ threadId: e.target.value })}
              >
                {threadOptions.length === 0 ? (
                  <option value={MAIN_THREAD_ID}>{t("Main Chat")}</option>
                ) : (
                  threadOptions.map((thread) => (
                    <option key={thread.id} value={thread.id}>
                      {threadDisplayLabel(thread)}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          </div>

          {isJsonItems ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="event-hook-items-path">
                  {t("Items path")}
                </FieldLabel>
                <Input
                  id="event-hook-items-path"
                  value={draft.itemsPath}
                  onChange={(e) => onDraftChange({ itemsPath: e.target.value })}
                  placeholder="data.items"
                  className="font-mono"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-hook-id-field">
                  {t("ID field")}
                </FieldLabel>
                <Input
                  id="event-hook-id-field"
                  value={draft.idField}
                  onChange={(e) => onDraftChange({ idField: e.target.value })}
                  placeholder="id"
                  className="font-mono"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-hook-title-field">
                  {t("Title field")}
                </FieldLabel>
                <Input
                  id="event-hook-title-field"
                  value={draft.titleField}
                  onChange={(e) => onDraftChange({ titleField: e.target.value })}
                  placeholder="title"
                  className="font-mono"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-hook-url-template">
                  {t("URL template")}
                </FieldLabel>
                <Input
                  id="event-hook-url-template"
                  value={draft.urlTemplate}
                  onChange={(e) => onDraftChange({ urlTemplate: e.target.value })}
                  placeholder="https://example.com/{{id}}"
                  className="font-mono"
                />
              </Field>
            </div>
          ) : null}

          {isJsonValue ? (
            <Field>
              <FieldLabel htmlFor="event-hook-value-path">
                {t("Items path")}
              </FieldLabel>
              <Input
                id="event-hook-value-path"
                value={draft.itemsPath}
                onChange={(e) => onDraftChange({ itemsPath: e.target.value })}
                placeholder="latest.version"
                className="font-mono"
              />
            </Field>
          ) : null}

          {isTextHash ? (
            <Field>
              <FieldLabel htmlFor="event-hook-regex-match">
                {t("Regex filter")}
              </FieldLabel>
              <Input
                id="event-hook-regex-match"
                value={draft.regexMatch}
                onChange={(e) => onDraftChange({ regexMatch: e.target.value })}
                placeholder="Version:\s*[0-9.]+"
                className="font-mono"
              />
            </Field>
          ) : null}

          <Field>
            <FieldLabel htmlFor="event-hook-instruction">
              {t("Follow-up instruction")}
            </FieldLabel>
            <Textarea
              id="event-hook-instruction"
              rows={2}
              value={draft.instruction}
              onChange={(e) => onDraftChange({ instruction: e.target.value })}
              placeholder={t(
                "Summarize new updates and notify me when new items appear.",
              )}
            />
          </Field>
        </FieldGroup>

        <div className="mt-3 flex justify-end">
          <Button
            type="submit"
            size="sm"
            data-testid="event-hook-submit"
            disabled={creating}
          >
            {creating ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Plus data-icon="inline-start" />
            )}
            {t("Create Event Hook")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
