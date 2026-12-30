import { DEFAULT_OWNER_TIMEZONE } from "@muse/shared";
import { useHeartbeatSettings } from "../../hooks/use-heartbeat-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import type { AntiNoiseDraft } from "../../lib/notification-settings-draft";
import { cn } from "../../lib/utils";
import { AntiNoiseSettingsCard } from "../settings/anti-noise-settings-card";
import { HeartbeatSettingsCard } from "../settings/heartbeat-settings-card";

/** Isolated Heartbeat section that mounts only Heartbeat + Owner timezone hooks. */
export function HeartbeatSectionView({
  embedded,
  standalone = false,
}: {
  embedded: boolean;
  standalone?: boolean;
}) {
  const heartbeat = useHeartbeatSettings();
  const ownerTimezone =
    useOwnerSettings().settings?.timezone ?? DEFAULT_OWNER_TIMEZONE;
  const card = (
    <HeartbeatSettingsCard
      settings={heartbeat.settings}
      enabledDraft={heartbeat.enabledDraft}
      intervalDraft={heartbeat.intervalDraft}
      timezone={ownerTimezone}
      loading={heartbeat.loading}
      saving={heartbeat.saving}
      notice={heartbeat.notice}
      onEnabledChange={heartbeat.setEnabledDraft}
      onIntervalChange={heartbeat.setIntervalDraft}
      onSubmit={() => void heartbeat.handleSave()}
    />
  );
  if (!standalone) return card;
  return (
    <section
      data-testid="notifications-panel"
      className={cn("flex flex-col gap-4", !embedded && "mt-10")}
    >
      {card}
    </section>
  );
}

/** Anti-noise section that loads Owner timezone only when anti-noise is rendered. */
export function AntiNoiseSectionView({
  draft,
  saving,
  notice,
  onDraftChange,
  onSubmit,
}: {
  draft: AntiNoiseDraft;
  saving: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onDraftChange: (next: AntiNoiseDraft) => void;
  onSubmit: () => void;
}) {
  const ownerTimezone =
    useOwnerSettings().settings?.timezone ?? DEFAULT_OWNER_TIMEZONE;
  return (
    <AntiNoiseSettingsCard
      draft={draft}
      timezone={ownerTimezone}
      saving={saving}
      notice={notice}
      onDraftChange={onDraftChange}
      onSubmit={onSubmit}
    />
  );
}
