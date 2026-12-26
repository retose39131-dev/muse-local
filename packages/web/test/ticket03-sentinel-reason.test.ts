import { describe, expect, it } from "vitest";
import { translateText } from "../src/lib/i18n";
import { sentinelReasonText } from "../src/lib/sentinel-reason";

const zh = (key: string, vars?: Record<string, string | number>): string =>
  translateText("zh-CN", key, vars);
const en = (key: string, vars?: Record<string, string | number>): string =>
  translateText("en", key, vars);
const TAINTED_EN =
  "Run accessed sensitive data; outbound access to {host} requires Owner approval";

describe("Ticket 03 Sentinel reason localization", () => {
  it("renders tainted egress and email redaction reasons in Simplified Chinese", () => {
    expect(
      sentinelReasonText(
        {
          reason: TAINTED_EN,
          reasonCode: "tainted_egress_requires_approval",
          reasonParams: { host: "example.com" },
        },
        zh,
      ),
    ).toBe("任务已读取私密数据，向 example.com 发出的出站请求需要主人审批");

    expect(
      sentinelReasonText(
        {
          reason: TAINTED_EN,
          reasonCode: "tainted_egress_requires_approval",
          reasonParams: { host: "example.com" },
        },
        en,
      ),
    ).toBe(
      "Run accessed sensitive data; outbound access to example.com requires Owner approval",
    );

    expect(
      sentinelReasonText(
        {
          reason:
            "Run accessed sensitive data; outbound access to docs.example.com requires Owner approval",
          reasonCode: null,
          reasonParams: null,
        },
        zh,
      ),
    ).toBe(
      "任务已读取私密数据，向 docs.example.com 发出的出站请求需要主人审批",
    );

    expect(
      sentinelReasonText(
        {
          reason:
            "任务已读取私密数据，向 legacy.example.com 发出的出站请求需要主人审批",
          reasonCode: null,
          reasonParams: null,
        },
        en,
      ),
    ).toBe(
      "Run accessed sensitive data; outbound access to legacy.example.com requires Owner approval",
    );

    expect(
      sentinelReasonText(
        {
          reason: "Sensitive email content redacted: {categories}",
          reasonCode: "email_sensitive_content_redacted",
          reasonParams: {
            categories: "one_time_code,reset_link,magic_link",
          },
        },
        zh,
      ),
    ).toBe("已脱敏敏感邮件内容：一次性验证码、密码重置链接、Magic Link");
  });
});
