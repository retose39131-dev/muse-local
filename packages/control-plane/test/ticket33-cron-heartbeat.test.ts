import { describe, expect, it } from "vitest";
import {
  CronExpressionError,
  nextCronOccurrence,
  validateCronExpression,
} from "../src/routines/cron.js";
import { extractHeartbeatChecklistItems } from "../src/heartbeat/service.js";
import {
  isNoActionSummary,
  isWithinQuietHours,
} from "../src/notifications/service.js";

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

describe("Ticket 33 timezone-aware Cron evaluation", () => {
  it("evaluates standard Cron expressions in the configured IANA timezone", () => {
    // 2026-03-15T07:30Z is 15:30 in Asia/Shanghai, so the next 08:00 local
    // occurrence is on March 16 at 00:00Z.
    expect(
      iso(
        nextCronOccurrence(
          "0 8 * * *",
          new Date("2026-03-15T07:30:00.000Z"),
          "Asia/Shanghai",
        ),
      ),
    ).toBe("2026-03-16T00:00:00.000Z");

    // 2026-03-15T00:00Z is 08:00 in Asia/Shanghai; the next 09:00 local slot
    // is 01:00Z the same day. Monday-only schedules also respect local days.
    expect(
      iso(
        nextCronOccurrence(
          "0 9 * * *",
          new Date("2026-03-15T00:00:00.000Z"),
          "Asia/Shanghai",
        ),
      ),
    ).toBe("2026-03-15T01:00:00.000Z");
    expect(
      iso(
        nextCronOccurrence(
          "0 9 * * 1",
          new Date("2026-03-15T00:00:00.000Z"),
          "Asia/Shanghai",
        ),
      ),
    ).toBe("2026-03-16T01:00:00.000Z");
  });

  it("supports UTC offsets, including half-hour and negative offsets", () => {
    expect(
      iso(
        nextCronOccurrence(
          "0 9 * * *",
          new Date("2026-03-15T00:00:00.000Z"),
          "Asia/Kolkata",
        ),
      ),
    ).toBe("2026-03-15T03:30:00.000Z");

    expect(
      iso(
        nextCronOccurrence(
          "0 9 * * *",
          new Date("2026-03-15T12:00:00.000Z"),
          "America/New_York",
        ),
      ),
    ).toBe("2026-03-15T13:00:00.000Z");
  });

  it("skips nonexistent local times on DST spring-forward and adapts after the offset change", () => {
    // US DST starts 2026-03-08 at 02:00 local: 02:30 does not exist that day.
    expect(
      iso(
        nextCronOccurrence(
          "30 2 * * *",
          new Date("2026-03-07T12:00:00.000Z"),
          "America/New_York",
        ),
      ),
    ).toBe("2026-03-09T06:30:00.000Z");

    // After the spring offset change, 09:00 local is 13:00Z (EDT).
    expect(
      iso(
        nextCronOccurrence(
          "0 9 * * *",
          new Date("2026-03-08T06:00:00.000Z"),
          "America/New_York",
        ),
      ),
    ).toBe("2026-03-08T13:00:00.000Z");
  });

  it("handles DST fall-back without duplicating a repeated wall-clock slot", () => {
    // US DST ends 2026-11-01 at 02:00 local; 01:30 occurs twice. The next
    // occurrence from Oct 31 is the first 01:30 (05:30Z), and after it fires
    // the following slot is the next day's 01:30 (06:30Z EST).
    expect(
      iso(
        nextCronOccurrence(
          "30 1 * * *",
          new Date("2026-10-31T12:00:00.000Z"),
          "America/New_York",
        ),
      ),
    ).toBe("2026-11-01T05:30:00.000Z");
    expect(
      iso(
        nextCronOccurrence(
          "30 1 * * *",
          new Date("2026-11-01T05:31:00.000Z"),
          "America/New_York",
        ),
      ),
    ).toBe("2026-11-02T06:30:00.000Z");
  });

  it("keeps UTC as the direct-helper default and supports macros in any timezone", () => {
    expect(
      iso(
        nextCronOccurrence(
          "0 8 * * *",
          new Date("2026-03-15T07:30:00.000Z"),
        ),
      ),
    ).toBe("2026-03-15T08:00:00.000Z");
    expect(
      iso(
        nextCronOccurrence(
          "@hourly",
          new Date("2026-03-15T00:30:00.000Z"),
          "Asia/Shanghai",
        ),
      ),
    ).toBe("2026-03-15T01:00:00.000Z");
  });

  it("rejects invalid IANA timezones", () => {
    expect(() =>
      nextCronOccurrence(
        "0 8 * * *",
        new Date("2026-03-15T07:30:00.000Z"),
        "Not/A_Zone",
      ),
    ).toThrow(CronExpressionError);
    expect(() =>
      validateCronExpression("0 8 * * *", "Not/A_Zone"),
    ).toThrow(CronExpressionError);
    expect(() =>
      validateCronExpression("0 8 * * *", "Asia/Shanghai"),
    ).not.toThrow();
  });
});

describe("Ticket 33 Heartbeat checklist parsing", () => {
  it("parses only explicit unchecked Markdown checklist items", () => {
    const markdown = [
      "# Heartbeat",
      "",
      "This prose explains the recurring checks and must not trigger a Run.",
      "",
      "<!-- - [ ] Commented out item -->",
      "- [ ] Check today's inbox",
      "* [ ] Review the calendar",
      "- [x] Already completed item",
      "- [X] Another completed item",
      "- plain bullet without checkbox",
      "1. numbered item",
      "  - [ ] Nested unchecked item",
      "- [ ]   ",
      "",
      "---",
    ].join("\n");

    expect(extractHeartbeatChecklistItems(markdown)).toEqual([
      "Check today's inbox",
      "Review the calendar",
      "Nested unchecked item",
    ]);
  });

  it("returns no items for headings, comments and plain explanatory prose", () => {
    expect(
      extractHeartbeatChecklistItems(
        "# Heartbeat\n\nThis is just documentation.\n<!-- done -->\n---\n",
      ),
    ).toEqual([]);
    expect(extractHeartbeatChecklistItems("")).toEqual([]);
  });
});

describe("Ticket 33 anti-noise helpers", () => {
  it("evaluates quiet hours in the Owner timezone including crossing midnight", () => {
    expect(
      isWithinQuietHours(
        new Date("2026-03-15T16:00:00.000Z"), // 00:00 Asia/Shanghai
        "Asia/Shanghai",
        "23:00",
        "08:00",
      ),
    ).toBe(true);
    expect(
      isWithinQuietHours(
        new Date("2026-03-15T15:00:00.000Z"), // 23:00 Asia/Shanghai
        "Asia/Shanghai",
        "23:00",
        "08:00",
      ),
    ).toBe(true);
    expect(
      isWithinQuietHours(
        new Date("2026-03-16T00:00:00.000Z"), // 08:00 Asia/Shanghai
        "Asia/Shanghai",
        "23:00",
        "08:00",
      ),
    ).toBe(false);
    expect(
      isWithinQuietHours(
        new Date("2026-01-15T06:30:00.000Z"), // 01:30 New York (EST)
        "America/New_York",
        "01:00",
        "02:00",
      ),
    ).toBe(true);
  });

  it("detects empty, marker-only and no-action summaries", () => {
    expect(isNoActionSummary("")).toBe(true);
    expect(isNoActionSummary("   ")).toBe(true);
    expect(isNoActionSummary("[NO_ACTION]")).toBe(true);
    expect(isNoActionSummary("No actionable findings.")).toBe(true);
    expect(isNoActionSummary("Heartbeat completed with no actionable findings.")).toBe(
      true,
    );
    expect(isNoActionSummary("无需处理。")).toBe(true);
    expect(isNoActionSummary("Found two bills due tomorrow.")).toBe(false);
  });
});
