import type { ThreadDto } from "@muse/shared";
import { useEventHooks } from "../../hooks/use-event-hooks";
import { useI18n } from "../../lib/i18n";
import { resolveThreadDisplayLabel } from "../../lib/thread-label";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { EventHookCard } from "./event-hook-card";
import { EventHookFormCard } from "./event-hook-form-card";

export function EventHooksSection({
  threadOptions,
  ownerTimezone,
}: {
  threadOptions: ThreadDto[];
  ownerTimezone: string;
}) {
  const { t } = useI18n();
  const state = useEventHooks();

  return (
    <section
      data-testid="event-hooks-section"
      aria-label={t("Event Hooks")}
      className="flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-subheadline-emphasized text-text-secondary">
            {t("Event Hooks")} ({state.hooks.length})
          </h2>
          <p className="mt-0.5 text-caption-1 text-text-tertiary">
            {t(
              "Stateful monitors with baseline seeding and cursor deduplication under Sentinel tool.hooks. Empty checks burn zero model tokens.",
            )}
          </p>
        </div>
      </div>

      {state.notice ? (
        <AlertBanner tone={state.notice.kind} testId="event-hook-notice">
          {state.notice.text}
        </AlertBanner>
      ) : null}

      <EventHookFormCard
        draft={state.draft}
        onDraftChange={state.updateDraft}
        threadOptions={threadOptions}
        busy={state.busy}
        onSubmit={state.handleCreate}
      />

      {state.hooks.length === 0 && !state.loading ? (
        <EmptyState
          testId="event-hooks-empty"
          description={t(
            "No Event Hooks yet. Create one above or ask Muse in chat to monitor an API, RSS feed, or webpage.",
          )}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {state.hooks.map((hook) => (
            <EventHookCard
              key={hook.id}
              hook={hook}
              ownerTimezone={ownerTimezone}
              threadLabel={resolveThreadDisplayLabel(threadOptions, hook.threadId)}
              busy={state.busy}
              events={state.eventsByHook[hook.id]}
              eventsLoaded={Boolean(state.loadedHistoryIds[hook.id])}
              onCheckNow={state.handleCheckNow}
              onToggleEnabled={state.handleToggleEnabled}
              onDelete={state.handleDelete}
              onExpandEvents={state.handleLoadEvents}
            />
          ))}
        </div>
      )}
    </section>
  );
}
