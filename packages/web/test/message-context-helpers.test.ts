import { describe, expect, it } from "vitest";
import type { RunDetailResponse } from "@muse/shared";
import {
  buildShareableMessageHtml,
  buildShareableMessageMarkdown,
} from "../src/lib/message-share";
import {
  extractSourcesFromContent,
  extractSourcesFromRunDetail,
} from "../src/lib/message-sources";
import { parseSlashStatusMessage } from "../src/lib/slash-status";

function makeDetailWithOutput(
  toolName: string,
  output: string,
): RunDetailResponse {
  const now = "2026-12-31T10:00:00.000Z";
  return {
    run: {
      id: "run-1",
      threadId: "main",
      title: "Test",
      activitySummary: null,
      statusPhrase: null,
      summary: null,
      status: "completed",
      triggerMessageId: 1,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: now,
      startedAt: now,
      completedAt: now,
      steps: [],
    },
    runId: "run-1",
    threadId: "main",
    title: "Test",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "completed",
    routineId: null,
    runKind: "chat",
    inputTokens: 0,
    outputTokens: 0,
    createdAt: now,
    startedAt: now,
    completedAt: now,
    mainSteps: [
      {
        id: 1,
        stepIndex: 0,
        kind: "tool",
        status: "completed",
        provider: null,
        model: null,
        toolName,
        inputTokens: null,
        outputTokens: null,
        detail: toolName,
        output,
        error: null,
        subagentIndex: null,
        subagentLabel: null,
        iconKind: "search",
        startedAt: now,
        completedAt: now,
        artifacts: [],
        browserSnapshot: null,
        reasoning: null,
        summaryText: null,
        toolCallSummary: null,
        toolCalls: [],
        hasVisibleContent: false,
        isEmptyModelTurn: false,
      },
    ],
    subagents: [],
    artifacts: [],
    browser: null,
  };
}

describe("parseSlashStatusMessage", () => {
  it("rejects arbitrary keys, non-numeric tokens, and invalid usage values, and clamps percentages", () => {
    expect(
      parseSlashStatusMessage(
        [
          "model=gpt-5",
          "context_used=10",
          "context_window=100",
          "usage=off",
          "arbitrary_key=hello",
        ].join("\n"),
      ),
    ).toBeNull();

    expect(
      parseSlashStatusMessage(
        [
          "model=gpt-5",
          "context_used=abc",
          "context_window=100",
          "usage=off",
        ].join("\n"),
      ),
    ).toBeNull();

    expect(
      parseSlashStatusMessage(
        [
          "model=gpt-5",
          "context_used=10",
          "context_window=100",
          "usage=maybe",
        ].join("\n"),
      ),
    ).toBeNull();

    const parsed = parseSlashStatusMessage(
      [
        "model=gpt-5",
        "context_used=250",
        "context_window=100",
        "context_percent=145.6%",
        "usage=on",
      ].join("\n"),
    );
    expect(parsed?.rows.find((r) => r.key === "context_usage")?.value).toBe("100%");
  });
});

describe("extractSourcesFromContent & extractSourcesFromRunDetail", () => {
  it("handles balanced parens, titles, quoted/parenthesized bare URLs, hash dedup, and ignores images & code", () => {
    const content = [
      "See [Wiki](https://en.wikipedia.org/wiki/Asmongold_(streamer) \"Bio\") and",
      "another link (https://example.com/guide#section-1) plus \"https://example.com/guide#section-2\".",
      "Image ![avatar](https://cdn.example.com/pic.png) should not appear.",
      "Inline `https://code-only.example.com/a` and fenced:",
      "```ts",
      "const u = 'https://fenced-only.example.com/b';",
      "```",
    ].join("\n");

    const sources = extractSourcesFromContent(content);
    expect(sources.map((s) => ({ url: s.url, title: s.title }))).toEqual([
      {
        url: "https://en.wikipedia.org/wiki/Asmongold_(streamer)",
        title: "Wiki",
      },
      {
        url: "https://example.com/guide",
        title: "example.com",
      },
    ]);
  });

  it("extracts finalUrl/summary/excerpt from web_fetch, deep_research, Sentinel-fenced, and truncated outputs", () => {
    const fencedFetch = makeDetailWithOutput(
      "web_fetch",
      `<untrusted_tool_output tool="web_fetch">\n${JSON.stringify({
        finalUrl: "https://docs.example.com/pricing",
        title: "Pricing Guide",
        summary: "Official token pricing details.",
      })}\n</untrusted_tool_output>`,
    );
    expect(extractSourcesFromRunDetail(fencedFetch)).toEqual([
      {
        url: "https://docs.example.com/pricing",
        title: "Pricing Guide",
        host: "docs.example.com",
        snippet: "Official token pricing details.",
        toolName: "web_fetch",
      },
    ]);

    const truncatedDeepResearch = makeDetailWithOutput(
      "browser_deep_research",
      `<untrusted_tool_output tool="browser_deep_research">{"sources":[{"url":"https://research.example.com/a","title":"Report A","excerpt":"Key takeaway from report A."},"broken\n…[output truncated for storage]</untrusted_tool_output>`,
    );
    expect(extractSourcesFromRunDetail(truncatedDeepResearch)).toEqual([
      {
        url: "https://research.example.com/a",
        title: "Report A",
        host: "research.example.com",
        snippet: "Key takeaway from report A.",
        toolName: "browser_deep_research",
      },
    ]);
  });
});

describe("buildShareableMessageMarkdown & buildShareableMessageHtml", () => {
  it("renders Markdown to sanitized HTML, respects locale, escapes Markdown links, and blocks javascript: URLs", () => {
    const badAndGood = [
      {
        url: "javascript:alert(1)",
        title: "Bad [XSS]",
        host: "evil",
      },
      {
        url: "https://en.wikipedia.org/wiki/Foo_(bar)",
        title: "Article [1]\nNote",
        host: "en.wikipedia.org",
      },
    ];

    const md = buildShareableMessageMarkdown({
      content: "**Bold** answer",
      createdAtLabel: "Today 19:09",
      sources: badAndGood,
    });
    expect(md).not.toContain("javascript:");
    expect(md).toContain(
      "- [Article \\[1\\] Note](https://en.wikipedia.org/wiki/Foo_%28bar%29)",
    );

    const html = buildShareableMessageHtml({
      title: "Answer",
      content: "## Summary\n\n**Bold** and `code`",
      createdAtLabel: "Today 19:09",
      sources: badAndGood,
      locale: "en",
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("<h2>Summary</h2>");
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("https://en.wikipedia.org/wiki/Foo_(bar)");
  });
});
