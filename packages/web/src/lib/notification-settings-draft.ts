import type { NotificationSettingsDto } from "@muse/shared";
import type { Translate } from "./i18n";

export interface AntiNoiseDraft {
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  dedupWindowMinutes: string;
}

export const DEFAULT_ANTI_NOISE_DRAFT: AntiNoiseDraft = {
  quietHoursEnabled: false,
  quietStart: "23:00",
  quietEnd: "08:00",
  dedupWindowMinutes: "5",
};

const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function mergeAntiNoiseDraft(
  settings: NotificationSettingsDto,
  current: AntiNoiseDraft,
): AntiNoiseDraft {
  return {
    quietHoursEnabled: settings.quietHoursEnabled ?? current.quietHoursEnabled,
    quietStart: settings.quietStart ?? current.quietStart,
    quietEnd: settings.quietEnd ?? current.quietEnd,
    dedupWindowMinutes: String(
      settings.dedupWindowMinutes ?? current.dedupWindowMinutes,
    ),
  };
}

export function antiNoiseDraftFromSettings(
  settings: NotificationSettingsDto,
): AntiNoiseDraft {
  return {
    quietHoursEnabled: settings.quietHoursEnabled,
    quietStart: settings.quietStart,
    quietEnd: settings.quietEnd,
    dedupWindowMinutes: String(settings.dedupWindowMinutes),
  };
}

export type AntiNoiseDraftValidation =
  | {
      ok: true;
      quietHoursEnabled: boolean;
      quietStart: string;
      quietEnd: string;
      dedupWindowMinutes: number;
    }
  | { ok: false; errorText: string };

export function validateAntiNoiseDraft(
  draft: AntiNoiseDraft,
  t: Translate,
): AntiNoiseDraftValidation {
  const quietStart = draft.quietStart.trim();
  const quietEnd = draft.quietEnd.trim();
  if (!CLOCK_PATTERN.test(quietStart) || !CLOCK_PATTERN.test(quietEnd)) {
    return {
      ok: false,
      errorText: t("Quiet hours must use HH:MM between 00:00 and 23:59."),
    };
  }
  const dedupRaw = draft.dedupWindowMinutes.trim();
  const dedupWindowMinutes = /^\d+$/.test(dedupRaw) ? Number(dedupRaw) : Number.NaN;
  if (
    !Number.isInteger(dedupWindowMinutes) ||
    dedupWindowMinutes < 0 ||
    dedupWindowMinutes > 1440
  ) {
    return {
      ok: false,
      errorText: t(
        "Dedup window must be an integer between 0 and 1440 minutes.",
      ),
    };
  }
  return {
    ok: true,
    quietHoursEnabled: draft.quietHoursEnabled,
    quietStart,
    quietEnd,
    dedupWindowMinutes,
  };
}

export function formatNotificationError(error: unknown, t: Translate): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return t(error.message);
  }
  return t("Something went wrong");
}
