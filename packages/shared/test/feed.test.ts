import { describe, expect, it } from "vitest";
import {
  feedPostCreateRequestSchema,
  isSafeFeedHttpUrl,
  normalizeSafeFeedUrl,
} from "../src/index.js";

describe("Feed URL validation helpers", () => {
  it("normalizes blank and nullish values to null", () => {
    for (const value of [null, undefined, "", "   ", "\t\n"]) {
      expect(isSafeFeedHttpUrl(value), JSON.stringify(value)).toBe(false);
      expect(normalizeSafeFeedUrl(value), JSON.stringify(value)).toBeNull();
    }
  });

  it("accepts and normalizes valid http and https URLs", () => {
    expect(isSafeFeedHttpUrl("https://example.com/post")).toBe(true);
    expect(normalizeSafeFeedUrl("https://example.com/post")).toBe(
      "https://example.com/post",
    );
    expect(normalizeSafeFeedUrl("  http://localhost:3000/a?b=1  ")).toBe(
      "http://localhost:3000/a?b=1",
    );
    expect(normalizeSafeFeedUrl("HTTPS://Example.COM/Path")).toBe(
      "https://example.com/Path",
    );
  });

  it("rejects unsafe schemes and malformed URLs", () => {
    const invalidUrls = [
      "javascript:alert(1)",
      "  JaVaScRiPt:alert(1)  ",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "ftp://example.com/a",
      "not a url",
      "http://",
    ];
    for (const url of invalidUrls) {
      expect(isSafeFeedHttpUrl(url), url).toBe(false);
      expect(normalizeSafeFeedUrl(url), url).toBeNull();
    }
  });
});

describe("feedPostCreateRequestSchema URL validation", () => {
  it("accepts omitted, null, blank (normalized to null), and valid http(s) URLs", () => {
    expect(
      feedPostCreateRequestSchema.safeParse({ title: "No URL" }).success,
    ).toBe(true);

    const nullResult = feedPostCreateRequestSchema.safeParse({
      title: "Null URL",
      url: null,
    });
    expect(nullResult.success).toBe(true);
    if (nullResult.success) expect(nullResult.data.url).toBeNull();

    const emptyResult = feedPostCreateRequestSchema.safeParse({
      title: "Empty URL",
      url: "",
    });
    expect(emptyResult.success).toBe(true);
    if (emptyResult.success) expect(emptyResult.data.url).toBeNull();

    const whitespaceResult = feedPostCreateRequestSchema.safeParse({
      title: "Whitespace URL",
      url: "   ",
    });
    expect(whitespaceResult.success).toBe(true);
    if (whitespaceResult.success) expect(whitespaceResult.data.url).toBeNull();

    const httpsResult = feedPostCreateRequestSchema.safeParse({
      title: "HTTPS URL",
      url: "https://example.com/ok",
    });
    expect(httpsResult.success).toBe(true);
    if (httpsResult.success) {
      expect(httpsResult.data.url).toBe("https://example.com/ok");
    }

    const httpResult = feedPostCreateRequestSchema.safeParse({
      title: "HTTP URL",
      url: "http://localhost:8080/feed",
    });
    expect(httpResult.success).toBe(true);
    if (httpResult.success) {
      expect(httpResult.data.url).toBe("http://localhost:8080/feed");
    }
  });

  it("rejects non-http(s) and malformed URLs", () => {
    for (const url of [
      "javascript:alert(1)",
      "  JaVaScRiPt:alert(1)  ",
      "java\tscript:alert(1)",
      "data:text/html,<svg onload=alert(1)>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "not-a-url",
    ]) {
      const parsed = feedPostCreateRequestSchema.safeParse({
        title: "Unsafe",
        url,
      });
      expect(parsed.success, url).toBe(false);
    }
  });
});
