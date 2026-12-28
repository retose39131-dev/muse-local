import { describe, expect, it } from "vitest";
import { computeDocumentStats } from "../src/lib/document-stats";

describe("computeDocumentStats", () => {
  it("returns zeroed stats for empty or whitespace-only documents", () => {
    expect(computeDocumentStats("")).toEqual({
      words: 0,
      characters: 0,
      readingMinutes: 0,
    });
    expect(computeDocumentStats("  \n\t\n")).toEqual({
      words: 0,
      characters: 0,
      readingMinutes: 0,
    });
  });

  it("counts English word runs and visible non-whitespace characters", () => {
    expect(computeDocumentStats("Hello, world!\nMuse works well.")).toEqual({
      words: 5,
      characters: 26,
      readingMinutes: 1,
    });
  });

  it("counts each CJK ideograph individually", () => {
    expect(computeDocumentStats("你好，世界。\n今天天气很好。")).toEqual({
      words: 10,
      characters: 13,
      readingMinutes: 1,
    });
  });

  it("mixes CJK ideographs and Latin/numeric word runs", () => {
    expect(computeDocumentStats("Hello 世界! Muse 记录 2 条记忆")).toEqual({
      words: 10,
      characters: 18,
      readingMinutes: 1,
    });
  });

  it("strips Markdown syntax, link URLs and fenced-code delimiters", () => {
    const markdown = [
      "# Release Plan",
      "",
      "Read [the guide](https://example.com/guide) and `inline`.",
      "",
      "```ts",
      "const answer = 42;",
      "```",
      "",
      "## Check",
    ].join("\n");

    expect(computeDocumentStats(markdown)).toEqual({
      words: 11,
      characters: 53,
      readingMinutes: 1,
    });
  });

  it("computes reading time from word count at 220 words per minute", () => {
    const markdown = Array.from(
      { length: 221 },
      (_, index) => `word${index}`,
    ).join(" ");
    const stats = computeDocumentStats(markdown);
    expect(stats.words).toBe(221);
    expect(stats.readingMinutes).toBe(2);
  });

  it("strips HTML tags/comments, nested blockquotes, trailing ATX hashes, parenthesized URLs and preserves Unicode/contractions/decimals", () => {
    const markdown = [
      "# Title ##",
      "",
      "> > Nested quote",
      "",
      "<div>Hello</div><!-- hidden comment --><br/>",
      "naïve café don't 3.14 [Rust](https://en.wikipedia.org/wiki/Rust_(lang))",
    ].join("\n");

    const stats = computeDocumentStats(markdown);
    expect(stats).toEqual({
      words: 9,
      characters: 43,
      readingMinutes: 1,
    });
  });
});
