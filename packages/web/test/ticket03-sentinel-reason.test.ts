import { describe, expect, it } from "vitest";
import { translateText } from "../src/lib/i18n";
import { sentinelReasonText } from "../src/lib/sentinel-reason";

const zh = (key: string, vars?: Record<string, string | number>): string =>
  translateText("zh-CN", key, vars);

describe("Ticket 03 Sentinel reason localization", () => {
  it("renders tainted egress and email redaction reasons in Simplified Chinese", () => {
    expect(
      sentinelReasonText(
        {
          reason: "任务已读取私密数据，向 {host} 发出的出站请求需要主人审批",
          reasonCode: "tainted_egress_requires_approval",
          reasonParams: { host: "example.com" },
        },
        zh,
      ),
    ).toBe("任务已读取私密数据，向 example.com 发出的出站请求需要主人审批");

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
