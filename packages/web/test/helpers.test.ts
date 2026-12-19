import { describe, expect, it } from "vitest";
import type { ArtifactDto, ChatMessageDto, BrowserStateDto, RunDto } from "@muse/shared";
import {
  formatFileModifiedLabel,
  formatRelativeShort,
  formatRelativeZh,
} from "../src/lib/time";
import { htmlToMarkdown, markdownToHtml } from "../src/lib/markdown-editor";
import { artifactsByMessage } from "../src/lib/chat-artifacts";
import { deriveBrowserTaskState } from "../src/lib/browser-activity";

const NOW = new Date("2026-12-18T12:00:00.000Z");

describe("relative time formatting", () => {
  it("formats long Chinese relative times for approval history", () => {
    expect(formatRelativeZh("2026-12-18T11:59:30.000Z", NOW)).toBe("刚刚");
    expect(formatRelativeZh("2026-12-18T11:35:00.000Z", NOW)).toBe("25分钟前");
    expect(formatRelativeZh("2026-12-17T14:00:00.000Z", NOW)).toBe("22小时前");
    expect(formatRelativeZh("2026-12-13T12:00:00.000Z", NOW)).toBe("5天前");
  });

  it("formats compact side chat activity ages", () => {
    expect(formatRelativeShort("2026-12-18T11:59:20.000Z", NOW)).toBe("1分钟");
    expect(formatRelativeShort("2026-12-18T11:00:00.000Z", NOW)).toBe("1小时");
    expect(formatRelativeShort("2026-12-16T12:00:00.000Z", NOW)).toBe("2天");
  });

  it("formats file modification labels like the System Files table", () => {
    expect(formatFileModifiedLabel("2026-12-18T05:00:00.000Z", NOW, "zh-CN")).toBe("7h");
    expect(formatFileModifiedLabel("2026-12-14T12:00:00.000Z", NOW, "zh-CN")).toMatch(/周/);
    expect(formatFileModifiedLabel("2026-12-11T12:00:00.000Z", NOW, "zh-CN")).toBe("12月11日");
  });
});

describe("markdown editor conversion", () => {
  it("renders markdown headings, emphasis and lists into editable HTML", () => {
    const html = markdownToHtml(
      "# HEARTBEAT.md\n\nRecurring *checks* for **your** worker.\n\n- First\n- Second\n\n1. One\n2. Two",
    );
    expect(html).toContain("<h1>HEARTBEAT.md</h1>");
    expect(html).toContain("<em>checks</em>");
    expect(html).toContain("<strong>your</strong>");
    expect(html).toContain("<ul><li>First</li><li>Second</li></ul>");
    expect(html).toContain("<ol><li>One</li><li>Two</li></ol>");
  });

  it("serializes editable HTML back into markdown", () => {
    const markdown = htmlToMarkdown(
      "<h1>HEARTBEAT.md</h1><p>Recurring <em>checks</em> for <strong>your</strong> worker.</p><ul><li>First</li><li>Second</li></ul><ol><li>One</li><li>Two</li></ol>",
    );
    expect(markdown).toBe(
      "# HEARTBEAT.md\n\nRecurring *checks* for **your** worker.\n\n- First\n- Second\n\n1. One\n2. Two",
    );
  });
});

function message(partial: Partial<ChatMessageDto> & { id: number }): ChatMessageDto {
  return {
    threadId: "main",
    role: "assistant",
    content: "hello",
    status: "complete",
    runId: "run-1",
    inputTokens: 0,
    outputTokens: 0,
    options: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...partial,
  };
}

function artifact(
  id: string,
  runId: string | null,
  extra: Partial<ArtifactDto> = {},
): ArtifactDto {
  return {
    id,
    title: id,
    fileName: `${id}.md`,
    kind: "markdown",
    mimeType: "text/markdown",
    size: 10,
    threadId: "main",
    runId,
    createdAt: NOW.toISOString(),
    ...extra,
  };
}

describe("inline chat artifact placement", () => {
  it("attaches artifacts to the last assistant message of the producing Run", () => {
    const messages = [
      message({ id: 1, role: "owner", runId: "run-1", content: "make it" }),
      message({ id: 2, role: "assistant", runId: "run-1", content: "working" }),
      message({ id: 3, role: "assistant", runId: "run-1", content: "done" }),
      message({ id: 4, role: "assistant", runId: "run-2", content: "other" }),
    ];
    const grouped = artifactsByMessage(messages, [
      artifact("a1", "run-1"),
      artifact("a2", "run-2"),
      artifact("orphan", null),
      artifact("shot", "run-1", {
        title: "百度首页截图",
        fileName: "baidu.png",
        kind: "image",
        mimeType: "image/png",
        browserScreenshot: true,
      }),
    ]);
    expect(grouped.get(3)?.map((item) => item.id)).toEqual(["a1"]);
    expect(grouped.get(4)?.map((item) => item.id)).toEqual(["a2"]);
    expect(grouped.get(2)).toBeUndefined();
    expect(grouped.get(1)).toBeUndefined();
  });

  it("does not place browser screenshot artifacts inline while leaving them in the Library list", () => {
    const messages = [
      message({ id: 1, role: "owner", runId: "run-1", content: "open baidu" }),
      message({ id: 2, role: "assistant", runId: "run-1", content: "done" }),
    ];
    const shot = artifact("shot", "run-1", {
      title: "百度首页截图",
      fileName: "baidu.png",
      kind: "image",
      mimeType: "image/png",
      browserScreenshot: true,
    });
    const grouped = artifactsByMessage(messages, [shot]);
    expect(grouped.get(2)).toBeUndefined();
    // The same Artifact remains a normal Library Artifact.
    expect(shot.kind).toBe("image");
  });
});

function browser(partial: Partial<BrowserStateDto> = {}): BrowserStateDto {
  return {
    available: true,
    activeRunId: "run-1",
    activeThreadId: "main",
    url: "https://example.com",
    title: "Example",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [{ runId: "run-1", threadId: "main", url: "https://example.com", title: "Example" }],
    vncPath: "/api/browser/vnc",
    ...partial,
  };
}

function run(partial: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-1",
    threadId: "main",
    title: "提交抽奖搜索",
    summary: null,
    status: "running",
    triggerMessageId: null,
    routineId: null,
    error: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: NOW.toISOString(),
    startedAt: NOW.toISOString(),
    completedAt: null,
    steps: [],
    ...partial,
  };
}

describe("active browser pill derivation", () => {
  it("shows the pill while a browser task is running on the current thread", () => {
    const state = deriveBrowserTaskState({
      browser: browser(),
      run: run(),
      threadId: "main",
      assistantOpen: false,
    });
    expect(state.visible).toBe(true);
    expect(state.actionTitle).toBe("提交抽奖搜索");
    expect(state.takeover).toBe(false);
  });

  it("keeps showing the card for an idle Browser Session after the Run completes", () => {
    const state = deriveBrowserTaskState({
      browser: browser(),
      run: run({ status: "completed" }),
      threadId: "main",
      assistantOpen: false,
    });
    expect(state.visible).toBe(true);
    expect(state.active).toBe(false);
    expect(state.takeover).toBe(false);
    expect(state.actionTitle).toBe("提交抽奖搜索");
  });

  it("hides the card once the Browser Session is destroyed", () => {
    const state = deriveBrowserTaskState({
      browser: browser({
        available: false,
        availability: "browser_error",
        activeRunId: null,
        activeThreadId: null,
        tabs: [],
      }),
      run: run({ status: "completed" }),
      threadId: "main",
      assistantOpen: false,
    });
    expect(state.visible).toBe(false);
  });

  it("hides the card when no Browser Session exists on the thread", () => {
    const state = deriveBrowserTaskState({
      browser: browser({ activeRunId: null, activeThreadId: null, tabs: [] }),
      run: run({ status: "completed" }),
      threadId: "main",
      assistantOpen: false,
    });
    expect(state.visible).toBe(false);
  });

  it("stays visible while Takeover is active even if no Run is running", () => {
    const state = deriveBrowserTaskState({
      browser: browser({
        activeRunId: null,
        takeoverLocked: true,
        takeoverThreadId: "main",
      }),
      run: null,
      threadId: "main",
      assistantOpen: true,
    });
    expect(state.visible).toBe(true);
    expect(state.takeover).toBe(true);
  });

  it("does not show another thread's browser run", () => {
    const state = deriveBrowserTaskState({
      browser: browser({
        activeThreadId: "side-1",
        takeoverThreadId: "side-1",
        tabs: [{ runId: "run-9", threadId: "side-1", url: "https://x", title: "x" }],
      }),
      run: run({ threadId: "main" }),
      threadId: "main",
      assistantOpen: false,
    });
    expect(state.visible).toBe(false);
  });
});
