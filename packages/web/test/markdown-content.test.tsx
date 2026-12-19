import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownContent } from "../src/components/ui/markdown-content";
import { RichMessageContent } from "../src/components/rich-cards";

describe("MarkdownContent", () => {
  it("renders GFM tables inside a rounded horizontally scrollable container", () => {
    const { container } = render(
      <MarkdownContent
        content={[
          "| 项目 | 价格 | 备注 |",
          "| --- | ---: | :--- |",
          "| 机票 | ¥3,200 | **含税** |",
          "| 酒店 | ¥1,800 | 4 晚 |",
        ].join("\n")}
      />,
    );
    const scroll = screen.getByTestId("markdown-table-scroll");
    expect(scroll.className).toContain("overflow-x-auto");
    expect(scroll.className).toContain("rounded-12");
    const table = screen.getByTestId("markdown-table");
    expect(table.tagName).toBe("TABLE");
    expect(scroll.contains(table)).toBe(true);
    expect(container.querySelectorAll("thead th").length).toBe(3);
    expect(container.querySelectorAll("tbody tr").length).toBe(2);
    expect(container.querySelector("tbody strong")?.textContent).toBe("含税");
    expect(scroll.textContent).toContain("¥3,200");
  });

  it("renders headings H1-H6 and inline styles including CJK punctuation bold", () => {
    const { container } = render(
      <MarkdownContent
        content={[
          "# 一级标题",
          "## 二级标题",
          "### 三级标题",
          "#### 四级标题",
          "##### 五级标题",
          "###### 六级标题",
          "",
          "**以后都用中文回复你。** 以及 **Routine (定时任务) ** 还有 *斜体*、~~删除线~~ 和 `inline()`。",
        ].join("\n")}
      />,
    );
    for (let level = 1; level <= 6; level += 1) {
      expect(container.querySelector(`h${level}`)?.textContent).toBe(
        `${["一", "二", "三", "四", "五", "六"][level - 1]}级标题`,
      );
    }
    const strongs = [...container.querySelectorAll("strong")].map(
      (node) => node.textContent,
    );
    expect(strongs).toContain("以后都用中文回复你。");
    expect(strongs).toContain("Routine (定时任务)");
    expect(container.querySelector("em")?.textContent).toBe("斜体");
    expect(container.querySelector("del")?.textContent).toBe("删除线");
    expect(container.querySelector("code")?.textContent).toBe("inline()");
  });

  it("does not treat snake_case tool or file names as italic emphasis", () => {
    const { container } = render(
      <MarkdownContent content="调用 memory_save 与 create_goal 更新 PROACTIVE_PREFERENCES.md，再试 _斜体_ 样式。" />,
    );
    expect(container.querySelector("em")?.textContent).toBe("斜体");
    expect(container.textContent).toContain("memory_save");
    expect(container.textContent).toContain("create_goal");
    expect(container.textContent).toContain("PROACTIVE_PREFERENCES.md");
  });

  it("renders fenced code blocks with a language badge and one-click copy", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <MarkdownContent
        content={["```ts", "const answer = 42;", "console.log(answer);", "```"].join("\n")}
      />,
    );
    expect(screen.getByTestId("markdown-code-language").textContent).toBe("ts");
    expect(screen.getByTestId("markdown-code-block").textContent).toContain(
      "const answer = 42;",
    );
    fireEvent.click(screen.getByTestId("markdown-code-copy"));
    expect(writeText).toHaveBeenCalledWith(
      "const answer = 42;\nconsole.log(answer);",
    );
    expect(await screen.findByText("已复制")).toBeTruthy();
  });

  it("renders nested ordered/unordered lists, task items and blockquotes", () => {
    const { container } = render(
      <MarkdownContent
        content={[
          "- 第一项",
          "  - 嵌套项",
          "    - 更深项",
          "- [x] 已完成任务",
          "- [ ] 待办任务",
          "",
          "1. 步骤一",
          "2. 步骤二",
          "",
          "> 引用第一行",
          "> > 嵌套引用",
        ].join("\n")}
      />,
    );
    const outerList = container.querySelector("ul");
    expect(outerList).toBeTruthy();
    expect(outerList?.querySelector("ul ul")).toBeTruthy();
    expect(container.querySelector("ol")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "已完成任务" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("checkbox", { name: "待办任务" }).getAttribute("aria-checked")).toBe("false");
    const quotes = screen.getAllByTestId("markdown-blockquote");
    expect(quotes.length).toBeGreaterThanOrEqual(2);
    expect(quotes[0]?.textContent).toContain("引用第一行");
    expect(quotes[0]?.querySelector("blockquote")).toBeTruthy();
  });

  it("renders safe external links in a new tab and blocks javascript URLs", () => {
    const { container } = render(
      <MarkdownContent
        content="访问 [Muse](https://muse.ai/docs) 或 [坏链接](javascript:alert(1)) 或 [大小写](JaVaScRiPt:alert(2))"
      />,
    );
    const link = screen.getByTestId("markdown-link");
    expect(link.getAttribute("href")).toBe("https://muse.ai/docs");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    const anchors = [...container.querySelectorAll("a")];
    expect(anchors.some((a) => /javascript:/i.test(a.getAttribute("href") ?? ""))).toBe(false);
    expect(container.textContent).toContain("坏链接");
    expect(container.textContent).toContain("大小写");
  });

  it("renders autolinks for bare https URLs safely", () => {
    render(<MarkdownContent content="文档在 https://muse.ai/docs 这里" />);
    const link = screen.getByTestId("markdown-link");
    expect(link.getAttribute("href")).toBe("https://muse.ai/docs");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("stops bare autolinks at fullwidth Chinese punctuation", () => {
    render(<MarkdownContent content="请看 https://muse.ai/docs，然后继续。" />);
    const link = screen.getByTestId("markdown-link");
    expect(link.getAttribute("href")).toBe("https://muse.ai/docs");
  });

  it("keeps indented continuation text after nested lists", () => {
    const { container } = render(
      <MarkdownContent
        content={["- 父项", "  - 子项", "  嵌套后的补充说明"].join("\n")}
      />,
    );
    expect(container.textContent).toContain("嵌套后的补充说明");
  });

  it("appends a trailing node (streaming cursor) to the final inline block", () => {
    render(
      <MarkdownContent
        content="正在生成 **内容"
        trailing={<span data-testid="cursor">|</span>}
      />,
    );
    expect(screen.getByTestId("cursor")).toBeTruthy();
  });
});

describe("RichMessageContent markdown integration", () => {
  it("keeps rich cards while rendering surrounding GFM markdown and streaming cursor", () => {
    const card = JSON.stringify({
      type: "progress",
      title: "准备进度",
      progress: 45,
    });
    const content = [
      "先看 **重点结论**：",
      "```muse-card",
      card,
      "```",
      "| 项 | 值 |",
      "| --- | --- |",
      "| 状态 | 进行中 |",
    ].join("\n");
    render(<RichMessageContent content={content} streaming />);
    expect(screen.getByTestId("rich-card").getAttribute("data-card-type")).toBe("progress");
    expect(screen.getByTestId("markdown-table")).toBeTruthy();
    expect(document.querySelector("strong")?.textContent).toBe("重点结论");
    expect(screen.getByTestId("streaming-cursor")).toBeTruthy();
  });
});
