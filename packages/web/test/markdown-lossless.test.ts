import { describe, expect, it } from "vitest";
import { escapeHtml, htmlToMarkdown, markdownToHtml } from "../src/lib/markdown-editor";

const COMPLEX_MARKDOWN = [
  "# 年度计划",
  "",
  "包含 **粗体**、*斜体*、`行内代码` 与 [文档链接](https://example.com/docs)。",
  "",
  "## 重点事项",
  "",
  "> 第一行引用",
  "> 第二行引用",
  "",
  "```ts",
  "const answer = 42;",
  "",
  "console.log(answer);",
  "```",
  "",
  "| 名称 | 状态 | 备注 |",
  "| --- | --- | --- |",
  "| 文档 | 完成 | 已审核 |",
  "| 发布 | 进行中 | 等待确认 |",
  "",
  "- 第一项",
  "- 第二项",
  "",
  "1. 步骤一",
  "2. 步骤二",
  "",
  "### 收尾",
  "",
  "结束段落。",
].join("\n");

describe("lossless Markdown roundtrip", () => {
  it("exposes shared HTML escaping for editor inline HTML commands", () => {
    expect(escapeHtml('<code class="x">a & b</code>')).toBe(
      "&lt;code class=&quot;x&quot;&gt;a &amp; b&lt;/code&gt;",
    );
  });

  it("renders fenced code blocks with language, blockquotes, links and tables into HTML", () => {
    const html = markdownToHtml(COMPLEX_MARKDOWN);
    expect(html).toContain('<pre><code class="language-ts" data-language="ts">const answer = 42;\n\nconsole.log(answer);</code></pre>');
    expect(html).toContain("<blockquote>");
    expect(html).toContain('<a href="https://example.com/docs">文档链接</a>');
    expect(html).toContain("<table>");
    expect(html).toContain("<thead>");
    expect(html).toContain("<tbody>");
    expect(html).toContain("<th>名称</th>");
    expect(html).toContain("<td>完成</td>");
    expect(html).toContain("<code>行内代码</code>");
    expect(html).toContain("<strong>粗体</strong>");
    expect(html).toContain("<em>斜体</em>");
  });

  it("roundtrips complex Markdown through HTML with zero content loss", () => {
    const html = markdownToHtml(COMPLEX_MARKDOWN);
    const markdown = htmlToMarkdown(html);
    expect(markdown).toBe(COMPLEX_MARKDOWN);
  });

  it("preserves table alignment markers", () => {
    const markdown = [
      "| 左对齐 | 居中 | 右对齐 |",
      "| :--- | :---: | ---: |",
      "| A | B | C |",
    ].join("\n");
    expect(htmlToMarkdown(markdownToHtml(markdown))).toBe(markdown);
  });

  it("keeps inline code literal when it contains markdown-like characters", () => {
    const markdown = "使用 `**not bold**` 与 `a_b_c` 示例。";
    expect(htmlToMarkdown(markdownToHtml(markdown))).toBe(markdown);
  });

  it("roundtrips blockquotes, inline code, fenced code blocks and horizontal rules losslessly", () => {
    const markdown = [
      "> 引用含 `行内代码` 与 **粗体**",
      "",
      "```ts",
      "const value = 1;",
      "```",
      "",
      "---",
      "",
      "结尾段落",
    ].join("\n");
    const html = markdownToHtml(markdown);
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<code>行内代码</code>");
    expect(html).toContain('<pre><code class="language-ts" data-language="ts">');
    expect(html).toContain("<hr>");
    expect(htmlToMarkdown(html)).toBe(markdown);
  });

  it("converts toolbar-generated block HTML into canonical Markdown blocks", () => {
    expect(htmlToMarkdown("<blockquote><p>引用</p></blockquote>")).toBe(
      "> 引用",
    );
    expect(htmlToMarkdown("<p>前 <code>inline</code> 后</p>")).toBe(
      "前 `inline` 后",
    );
    expect(htmlToMarkdown("<pre><code>line1\nline2</code></pre>")).toBe(
      "```\nline1\nline2\n```",
    );
    expect(htmlToMarkdown("<p>before</p>\n<hr>\n<p>after</p>")).toBe(
      "before\n\n---\n\nafter",
    );
  });

  it("drops unsafe javascript URLs instead of injecting them into HTML", () => {
    const html = markdownToHtml("[click](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<a ");
    expect(html).toContain("click");
  });

  it("converts pasted non-enumerated container elements like section and details without infinite recursion", () => {
    const markdown = htmlToMarkdown(
      "<section><details><summary>概要</summary><p>段落内容</p></details></section>",
    );
    expect(markdown).toContain("概要");
    expect(markdown).toContain("段落内容");
  });
});
