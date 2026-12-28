import { describe, expect, it } from "vitest";
import type { SentinelReasonCode } from "@muse/shared";
import { translateText } from "../src/lib/i18n";
import {
  AUDIT_FILTER_REASON_CODES,
  sentinelReasonLabel,
  sentinelReasonText,
} from "../src/lib/sentinel-reason";
import { formatRelativeTime, formatRelativeZh } from "../src/lib/time";

const zh = (key: string, vars?: Record<string, string | number>): string =>
  translateText("zh-CN", key, vars);
const en = (key: string, vars?: Record<string, string | number>): string =>
  translateText("en", key, vars);

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const INJECTION_ENTRY = {
  reason:
    "Potential indirect prompt injection detected in {source} ({categories}); output fenced and Run egress escalated to require approval",
  reasonCode: "prompt_injection_detected" as const,
  reasonParams: {
    source: "browser_read",
    categories: "instruction_override,data_exfiltration",
  },
};

describe("Ticket 02 v12 bilingual Sentinel reasons", () => {
  it("joins multi-category parameters with human-readable labels and locale delimiters", () => {
    expect(sentinelReasonText(INJECTION_ENTRY, zh, "zh-CN")).toContain(
      "指令覆盖、数据外泄",
    );
    expect(sentinelReasonText(INJECTION_ENTRY, en, "en")).toContain(
      "instruction override, data exfiltration",
    );
    expect(sentinelReasonText(INJECTION_ENTRY, en, "en")).not.toContain("、");
    expect(sentinelReasonText(INJECTION_ENTRY, en, "en")).not.toContain(
      "instruction_override",
    );

    expect(sentinelReasonText(INJECTION_ENTRY, zh)).toContain(
      "指令覆盖、数据外泄",
    );
    expect(sentinelReasonText(INJECTION_ENTRY, en)).toContain(
      "instruction override, data exfiltration",
    );
    expect(sentinelReasonText(INJECTION_ENTRY, en)).not.toContain("、");

    // Legacy spaced CSV and ideographic comma delimiters still normalize cleanly
    const spacedLegacy = {
      ...INJECTION_ENTRY,
      reasonParams: {
        source: "browser_read",
        categories: "instruction_override, data_exfiltration",
      },
    };
    expect(sentinelReasonText(spacedLegacy, zh, "zh-CN")).toContain(
      "指令覆盖、数据外泄",
    );
    expect(sentinelReasonText(spacedLegacy, en, "en")).toContain(
      "instruction override, data exfiltration",
    );

    const sensitiveWrite = {
      reason:
        "Sensitive Write ({category}) always requires Owner approval and cannot use Always allow",
      reasonCode: "sensitive_write_always_requires_approval" as const,
      reasonParams: { category: "credential_fill" },
    };
    expect(sentinelReasonText(sensitiveWrite, en, "en")).toContain(
      "Sensitive Write (credential fill)",
    );
    expect(sentinelReasonText(sensitiveWrite, zh, "zh-CN")).toContain(
      "敏感写入（凭据填充）",
    );
  });

  it("renders readable non-snake-case labels for every curated audit filter reason", () => {
    expect([...AUDIT_FILTER_REASON_CODES]).toEqual([
      "prompt_injection_detected",
      "prompt_injection_egress_requires_approval",
      "tainted_egress_requires_approval",
      "sensitive_write_always_requires_approval",
      "security_standin_token_cross_domain",
    ]);
    for (const code of AUDIT_FILTER_REASON_CODES) {
      const enLabel = sentinelReasonLabel(code, en);
      const zhLabel = sentinelReasonLabel(code, zh);
      expect(enLabel.trim().length).toBeGreaterThan(0);
      expect(enLabel).not.toContain("_");
      expect(enLabel).not.toMatch(CJK_RE);
      expect(zhLabel.trim().length).toBeGreaterThan(0);
      expect(zhLabel).not.toContain("_");
      expect(zhLabel).toMatch(CJK_RE);
      expect(zhLabel).not.toBe(enLabel);
    }
  });

  it("gracefully humanizes Sentinel reason codes outside the curated filter list", () => {
    const otherCode: SentinelReasonCode = "public_web_get_allowed";
    const enLabel = sentinelReasonLabel(otherCode, en);
    const zhLabel = sentinelReasonLabel(otherCode, zh);
    expect(enLabel).toBe("Public web get allowed");
    expect(enLabel).not.toContain("_");
    expect(zhLabel.trim().length).toBeGreaterThan(0);
    expect(zhLabel).not.toContain("_");
  });
});

const NOW = new Date("2026-12-18T12:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function isoBefore(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString();
}

describe("Ticket 02 v12 bilingual relative time", () => {
  it("formats relative time in Simplified Chinese across all thresholds", () => {
    expect(formatRelativeTime(isoBefore(30_000), NOW, "zh-CN")).toBe("刚刚");
    expect(formatRelativeTime(isoBefore(5 * MINUTE), NOW, "zh-CN")).toBe(
      "5分钟前",
    );
    expect(formatRelativeTime(isoBefore(3 * HOUR), NOW, "zh-CN")).toBe(
      "3小时前",
    );
    expect(formatRelativeTime(isoBefore(5 * DAY), NOW, "zh-CN")).toBe(
      "5天前",
    );
    expect(formatRelativeTime(isoBefore(90 * DAY), NOW, "zh-CN")).toBe(
      "3个月前",
    );
    expect(formatRelativeTime(isoBefore(800 * DAY), NOW, "zh-CN")).toBe(
      "2年前",
    );
  });

  it("formats relative time in English across all thresholds", () => {
    expect(formatRelativeTime(isoBefore(30_000), NOW, "en")).toBe("Just now");
    expect(formatRelativeTime(isoBefore(5 * MINUTE), NOW, "en")).toBe(
      "5m ago",
    );
    expect(formatRelativeTime(isoBefore(3 * HOUR), NOW, "en")).toBe(
      "3h ago",
    );
    expect(formatRelativeTime(isoBefore(5 * DAY), NOW, "en")).toBe("5d ago");
    expect(formatRelativeTime(isoBefore(90 * DAY), NOW, "en")).toBe(
      "3mo ago",
    );
    expect(formatRelativeTime(isoBefore(800 * DAY), NOW, "en")).toBe(
      "2y ago",
    );
  });

  it("keeps formatRelativeZh backward-compatible and locale-aware", () => {
    expect(formatRelativeZh(isoBefore(22 * HOUR), NOW)).toBe("22小时前");
    expect(formatRelativeZh(isoBefore(22 * HOUR), NOW, "en")).toBe(
      "22h ago",
    );
    expect(formatRelativeZh(isoBefore(30_000), NOW, "en")).toBe("Just now");
    expect(formatRelativeZh("not-a-date", NOW, "en")).toBe("");
    expect(formatRelativeTime(null, NOW, "en")).toBe("");
  });
});
