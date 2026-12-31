import { createHash } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import type { NotificationEventType, RunKind } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { notificationDedups } from "../db/schema.js";

const QUIET_HOURS_BYPASS_EVENTS = new Set<NotificationEventType>([
  "approval_created",
  "waiting_takeover",
  "budget_exceeded",
]);

const DEDUP_RETENTION_MS = 7 * 86_400_000;

export interface AntiNoiseSettings {
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  dedupWindowMinutes: number;
}

export interface AntiNoiseDispatchInput {
  event: NotificationEventType | "test";
  title: string;
  body: string;
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
}

export type AntiNoiseSuppression = "quiet_hours" | "duplicate";

export interface AntiNoiseGateOptions {
  db: MuseDatabase;
  clock: () => Date;
  getOwnerTimezone: () => string;
}

export function parseClockMinutes(raw: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function clockMinutesInZone(now: Date, timezone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(now)) {
    if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "minute") minute = Number(part.value);
  }
  return hour * 60 + minute;
}

/** Returns true when the given instant falls inside the local quiet window. */
export function isWithinQuietHours(
  now: Date,
  timezone: string,
  quietStart: string,
  quietEnd: string,
): boolean {
  const start = parseClockMinutes(quietStart);
  const end = parseClockMinutes(quietEnd);
  if (start === null || end === null || start === end) return false;
  let current: number;
  try {
    current = clockMinutesInZone(now, timezone);
  } catch {
    current = clockMinutesInZone(now, "UTC");
  }
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

/** Anti-noise gate for empty or explicit no-action background summaries. */
export function isNoActionSummary(summary: string | null | undefined): boolean {
  const text = (summary ?? "").trim();
  if (!text) return true;
  if (/\bNO_ACTION\b/i.test(text)) return true;
  const stripped = text
    .replace(/\[(?:NO_ACTION|NO_OP|SILENT)\]/gi, "")
    .trim();
  if (!stripped) return true;
  const noActionBody =
    "(?:no actionable (?:findings|items|updates|changes|progress)|nothing (?:to report|actionable|new)|no action (?:needed|required)|all clear|无实质进展|无需处理|暂无(?:实质)?(?:进展|更新|事项))";
  const anchored = new RegExp(
    `^(?:(?:heartbeat|routine|run|check-?in)\\s+(?:completed\\s+)?(?:with\\s+)?|(?:巡检|心跳)[^:：]{0,20}[:：]\\s*)?${noActionBody}(?:\\s*(?:today|right now|currently|for now|目前|现在))?[\\s.!。！]*$`,
    "i",
  );
  return anchored.test(text);
}

/**
 * Owns the Anti-noise rules that decide whether a notification is worth
 * interrupting the Owner: quiet-hours gating, cooldown deduplication and
 * no-action background summary suppression.
 */
export class AntiNoiseGate {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly getOwnerTimezone: () => string;

  constructor(options: AntiNoiseGateOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.getOwnerTimezone = options.getOwnerTimezone;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  isQuietHoursActive(
    settings: Pick<AntiNoiseSettings, "quietHoursEnabled" | "quietStart" | "quietEnd">,
  ): boolean {
    if (!settings.quietHoursEnabled) return false;
    return isWithinQuietHours(
      this.clock(),
      this.getOwnerTimezone(),
      settings.quietStart,
      settings.quietEnd,
    );
  }

  shouldSuppressBackgroundSummary(input: {
    summary?: string | null;
    routineId?: string | null;
    runKind?: RunKind;
  }): boolean {
    const background =
      Boolean(input.routineId) ||
      input.runKind === "routine" ||
      input.runKind === "event_hook" ||
      input.runKind === "heartbeat";
    return background && isNoActionSummary(input.summary);
  }

  dedupKey(input: AntiNoiseDispatchInput): string {
    const urgent =
      input.event !== "test" && QUIET_HOURS_BYPASS_EVENTS.has(input.event);
    const parts = [
      input.event,
      input.threadId ?? "",
      urgent ? input.approvalId ?? "" : "",
      urgent ? input.runId ?? "" : "",
      input.title.trim(),
      input.body.trim(),
    ];
    return createHash("sha256").update(parts.join("\u0000")).digest("hex");
  }

  private isDuplicateWithinWindow(key: string, windowMinutes: number): boolean {
    if (windowMinutes <= 0) return false;
    const row = this.db
      .select()
      .from(notificationDedups)
      .where(eq(notificationDedups.key, key))
      .get();
    if (!row) return false;
    return this.nowMs() - row.lastDispatchedAt < windowMinutes * 60_000;
  }

  private markDispatched(key: string, now: number): void {
    this.db
      .delete(notificationDedups)
      .where(lt(notificationDedups.updatedAt, now - DEDUP_RETENTION_MS))
      .run();
    this.db
      .insert(notificationDedups)
      .values({ key, lastDispatchedAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: notificationDedups.key,
        set: { lastDispatchedAt: now, updatedAt: now },
      })
      .run();
  }

  /**
   * Returns the suppression reason for a notification dispatch, or null when
   * it should be delivered. An allowed dispatch claims the dedup window.
   */
  shouldSuppressDispatch(
    input: AntiNoiseDispatchInput,
    settings: AntiNoiseSettings,
  ): AntiNoiseSuppression | null {
    const urgent =
      input.event !== "test" && QUIET_HOURS_BYPASS_EVENTS.has(input.event);
    if (input.event !== "test" && !urgent && this.isQuietHoursActive(settings)) {
      return "quiet_hours";
    }
    if (settings.dedupWindowMinutes > 0) {
      const key = this.dedupKey(input);
      if (this.isDuplicateWithinWindow(key, settings.dedupWindowMinutes)) {
        return "duplicate";
      }
      this.markDispatched(key, this.nowMs());
    }
    return null;
  }
}
