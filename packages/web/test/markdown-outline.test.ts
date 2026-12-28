import { describe, expect, it } from "vitest";
import { extractMarkdownOutline } from "../src/lib/markdown-outline";

describe("extractMarkdownOutline", () => {
  it("returns an empty outline for empty or heading-free documents", () => {
    expect(extractMarkdownOutline("")).toEqual([]);
    expect(extractMarkdownOutline("   \n\t\n")).toEqual([]);
    expect(extractMarkdownOutline("#hashtag\nplain paragraph")).toEqual([]);
    expect(extractMarkdownOutline("###")).toEqual([]);
  });

  it("parses nested H1-H3 headings with 1-based line numbers and strips inline markup", () => {
    const markdown = [
      "# **Title** #",
      "intro",
      "## `Section` One",
      "### [Link](https://example.com) *italic* ###",
      "#### Ignored depth",
      "## Section One",
    ].join("\n");

    expect(extractMarkdownOutline(markdown)).toEqual([
      { id: "title", level: 1, text: "Title", line: 1, occurrence: 0 },
      {
        id: "section-one",
        level: 2,
        text: "Section One",
        line: 3,
        occurrence: 0,
      },
      {
        id: "link-italic",
        level: 3,
        text: "Link italic",
        line: 4,
        occurrence: 0,
      },
      {
        id: "section-one-2",
        level: 2,
        text: "Section One",
        line: 6,
        occurrence: 1,
      },
    ]);
  });

  it("ignores heading-like lines inside backtick and tilde fenced code blocks", () => {
    const markdown = [
      "# Before",
      "```md",
      "# Hidden in backticks",
      "## Also hidden",
      "```",
      "## Middle",
      "~~~txt",
      "### Hidden in tildes",
      "~~~",
      "### After",
    ].join("\n");

    expect(extractMarkdownOutline(markdown).map((item) => item.text)).toEqual([
      "Before",
      "Middle",
      "After",
    ]);
    expect(extractMarkdownOutline(markdown).map((item) => item.line)).toEqual([
      1, 6, 10,
    ]);
  });

  it("disambiguates duplicate heading titles deterministically", () => {
    const markdown = ["## Notes", "## Notes", "### Notes"].join("\n");
    const first = extractMarkdownOutline(markdown);
    const second = extractMarkdownOutline(markdown);

    expect(first).toEqual(second);
    expect(first.map((item) => item.id)).toEqual(["notes", "notes-2", "notes-3"]);
    expect(first.map((item) => item.occurrence)).toEqual([0, 1, 2]);
    expect(new Set(first.map((item) => item.id)).size).toBe(first.length);
  });

  it("normalizes CRLF line endings and keeps unique ids on slug collisions", () => {
    const markdown = "# Notes\r\n# Notes 2\r\n# Notes\r\n";
    const outline = extractMarkdownOutline(markdown);

    expect(outline.map((item) => item.line)).toEqual([1, 2, 3]);
    expect(new Set(outline.map((item) => item.id)).size).toBe(3);
  });

  it("strips inline emphasis, code spans, and images", () => {
    const markdown = [
      "# __Bold__ and _em_",
      "## `code` and ~~strike~~",
      "### ![Alt](https://example.com/a.png) Image",
    ].join("\n");

    expect(extractMarkdownOutline(markdown).map((item) => item.text)).toEqual([
      "Bold and em",
      "code and strike",
      "Alt Image",
    ]);
  });

  it("preserves snake_case and backtick identifiers without stripping internal underscores", () => {
    const markdown = [
      "## Use `sandbox_run_command` helper",
      "### prompt_injection_egress_requires_approval",
      "## `a_b_c` and _italic_ word",
    ].join("\n");

    expect(extractMarkdownOutline(markdown).map((item) => item.text)).toEqual([
      "Use sandbox_run_command helper",
      "prompt_injection_egress_requires_approval",
      "a_b_c and italic word",
    ]);
  });

  it("does not treat inline triple-backtick code spans as unclosed code fences", () => {
    const markdown = [
      "# Intro",
      "",
      "```inline code```",
      "",
      "## Real Section",
      "### Sub Section",
    ].join("\n");

    expect(extractMarkdownOutline(markdown).map((item) => item.text)).toEqual([
      "Intro",
      "Real Section",
      "Sub Section",
    ]);
  });

  it("counts occurrence by exact text separately from slug deduplication", () => {
    const markdown = ["# Foo-Bar", "## Foo Bar", "## Foo Bar"].join("\n");
    expect(extractMarkdownOutline(markdown)).toEqual([
      { id: "foo-bar", level: 1, text: "Foo-Bar", line: 1, occurrence: 0 },
      { id: "foo-bar-2", level: 2, text: "Foo Bar", line: 2, occurrence: 0 },
      { id: "foo-bar-3", level: 2, text: "Foo Bar", line: 3, occurrence: 1 },
    ]);
  });
});
