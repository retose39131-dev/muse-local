import { describe, expect, it } from "vitest";
import { aggregateRedactions } from "../src/connectors/tools.js";
import {
  EMAIL_REDACTION_PLACEHOLDERS,
  sanitizeEmailText,
} from "../src/sentinel/email-filter.js";

describe("Ticket 01 email sensitive content filtering", () => {
  it("redacts separated and newline-separated OTP codes in context", () => {
    const samples = [
      "Your verification code is:\n\n482910",
      "Your login code: 123-456",
      "Your verification code is 123 456",
      "Your verification code is G-829104",
    ];
    for (const sample of samples) {
      const result = sanitizeEmailText(sample);
      expect(result.redactions?.otpCodes).toBe(1);
      expect(result.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
      expect(result.text).not.toMatch(/482910|123-456|123 456|G-829104/);
    }
  });

  it("does not mask ordinary years or monetary amounts near a verification prompt", () => {
    const result = sanitizeEmailText(
      "Your verification code is 482910. Invoice #2026 for $12.99 or $123 456 is ready.",
    );
    expect(result.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(result.redactions?.otpCodes).toBe(1);
    expect(result.text).toContain("Invoice #2026 for $12.99 or $123 456 is ready.");
  });

  it("does not mask separated monetary amounts prefixed with a currency code near a verification prompt", () => {
    const result = sanitizeEmailText(
      "Your verification code is 482910. Total due USD 1234 or EUR 2500 is not a code.",
    );
    expect(result.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(result.redactions?.otpCodes).toBe(1);
    expect(result.text).toContain("USD 1234");
    expect(result.text).toContain("EUR 2500");
  });

  it("does not mask ISO dates or full-width/Chinese currency amounts while redacting adjacent 4-digit year-like codes", () => {
    const safe = sanitizeEmailText(
      "Your verification code is 482910 on 2026-04-15 for ￥2500 (3000元).",
    );
    expect(safe.redactions?.otpCodes).toBe(1);
    expect(safe.text).toContain("2026-04-15");
    expect(safe.text).toContain("￥2500");
    expect(safe.text).toContain("3000元");

    const adjacent = sanitizeEmailText("Your verification code is: 2026");
    expect(adjacent.redactions?.otpCodes).toBe(1);
    expect(adjacent.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(adjacent.text).not.toContain("2026");
  });

  it("aggregates notices across multiple messages with different redaction categories", () => {
    const otp = sanitizeEmailText(
      "Your verification code is 482910",
    ).redactions;
    const reset = sanitizeEmailText(
      "Reset your password: https://accounts.example.com/reset-password?token=reset-secret",
    ).redactions;
    const magic = sanitizeEmailText(
      "Sign in with https://app.example.com/magic-link?token=magic-secret",
    ).redactions;

    const merged = aggregateRedactions([otp, reset, magic]);
    expect(merged).toMatchObject({
      otpCodes: 1,
      resetLinks: 1,
      magicLinks: 1,
      total: 3,
      categories: ["one_time_code", "reset_link", "magic_link"],
    });
    expect(merged?.notice).toContain("一次性验证码");
    expect(merged?.notice).toContain("密码重置链接");
    expect(merged?.notice).toContain("Magic Link");
  });

  it("strips HTML markup and decodes &amp; query params so HTML-only transactional emails cannot bypass OTP or magic-link redaction", () => {
    const htmlEmail = `
      <html><head><style>.otp { font-weight: bold; }</style></head>
      <body>
        <table>
          <tr>
            <td style="padding: 16px; font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #222222; background: #fafafa;">Verification code</td>
            <td style="padding: 16px; font-size: 24px; letter-spacing: 4px; font-weight: 700;">918273</td>
          </tr>
        </table>
        <p>Or sign in directly: <a href="https://auth.example.com/signin?next=/&amp;token=secret-magic-xyz">Sign in</a></p>
      </body></html>
    `;
    const result = sanitizeEmailText(htmlEmail);
    expect(result.redactions?.otpCodes).toBe(1);
    expect(result.redactions?.magicLinks).toBe(1);
    expect(result.text).not.toContain("918273");
    expect(result.text).not.toContain("secret-magic-xyz");
    expect(result.text).not.toContain("<table");
    expect(result.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(result.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.magic_link);
  });
});
