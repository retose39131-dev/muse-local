const formatterCache = new Map<string, Intl.DateTimeFormat>();

export interface ZonedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface WallDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second?: number;
}

function createFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

export function isValidIanaTimeZone(value: string): boolean {
  const timeZone = value.trim();
  if (!timeZone) return false;
  try {
    createFormatter(timeZone).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const zone = timeZone.trim();
  if (!zone) throw new RangeError("Timezone cannot be empty");
  const cached = formatterCache.get(zone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = createFormatter(zone);
    formatter.format(new Date(0));
  } catch {
    throw new RangeError(`Invalid IANA timezone: ${timeZone}`);
  }
  formatterCache.set(zone, formatter);
  return formatter;
}

export function getZonedDateTimeParts(
  instant: Date,
  timeZone: string,
): ZonedDateTimeParts {
  const formatter = getFormatter(timeZone);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of formatter.formatToParts(instant)) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value);
    else if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "second") second = Number(part.value);
  }
  return { year, month, day, hour: hour % 24, minute, second };
}

function offsetAt(
  instantMs: number,
  formatter: Intl.DateTimeFormat,
): number {
  const floored = Math.floor(instantMs / 1000) * 1000;
  const parts = getZonedDateTimeParts(new Date(floored), formatter.resolvedOptions().timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - floored;
}

/**
 * Collect every UTC offset observable around a civil date. Sampling every six
 * hours over a four-day span catches normal DST transitions (including
 * half-hour shifts) while keeping formatter calls cheap.
 */
export function getTimeZoneOffsetsForCivilDay(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): number[] {
  const formatter = getFormatter(timeZone);
  const offsets = new Set<number>();
  const center = Date.UTC(year, month - 1, day, 12);
  for (let step = -48; step <= 48; step += 6) {
    offsets.add(offsetAt(center + step * 3_600_000, formatter));
  }
  return [...offsets];
}

/**
 * Map a local wall-clock time to the earliest matching UTC instant. Returns
 * null for nonexistent local times (spring-forward gaps); ambiguous times
 * (fall-back overlaps) resolve to the first occurrence so a slot fires once.
 */
export function resolveZonedWallTime(
  wall: WallDateTimeParts,
  timeZone: string,
  offsets?: readonly number[],
): Date | null {
  const expectedSecond = wall.second ?? 0;
  const wallMs = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    expectedSecond,
  );
  if (Number.isNaN(wallMs)) return null;
  const zoneOffsets =
    offsets ??
    getTimeZoneOffsetsForCivilDay(wall.year, wall.month, wall.day, timeZone);
  let earliest: number | null = null;
  for (const offset of zoneOffsets) {
    const candidate = wallMs - offset;
    const parts = getZonedDateTimeParts(new Date(candidate), timeZone);
    if (
      parts.year === wall.year &&
      parts.month === wall.month &&
      parts.day === wall.day &&
      parts.hour === wall.hour &&
      parts.minute === wall.minute &&
      parts.second === expectedSecond
    ) {
      if (earliest === null || candidate < earliest) earliest = candidate;
    }
  }
  return earliest === null ? null : new Date(earliest);
}

/**
 * Resolve a timezone-less local datetime string (for example the value of an
 * HTML datetime-local input, `2026-03-16T08:30`) in the provided IANA zone.
 */
export function resolveLocalDateTimeInTimeZone(
  value: string,
  timeZone: string,
): Date | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/.exec(
      value.trim(),
    );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const milliseconds = match[7] ? Number(match[7].padEnd(3, "0")) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() + 1 !== month ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }
  try {
    const resolved = resolveZonedWallTime(
      { year, month, day, hour, minute, second },
      timeZone,
    );
    if (!resolved) return null;
    return new Date(resolved.getTime() + milliseconds);
  } catch {
    return null;
  }
}

/** Format an instant as a datetime-local input value in a specific timezone. */
export function formatDateTimeLocalInput(
  instant: Date,
  timeZone: string,
): string {
  const parts = getZonedDateTimeParts(instant, timeZone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(
    parts.hour,
  )}:${pad(parts.minute)}`;
}
