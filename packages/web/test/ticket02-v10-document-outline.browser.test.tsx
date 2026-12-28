import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentEditor } from "../src/components/common/document-editor";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const FENCED_OUTLINE_MARKDOWN = [
  "# Release Plan",
  "",
  "Intro paragraph.",
  "",
  "## Rollout",
  "",
  "### Canary",
  "",
  "```bash",
  "# fake-code-comment",
  "## fake nested comment",
  "```",
  "",
  "## Verification",
].join("\n");

function renderDocumentEditor({
  markdown = FENCED_OUTLINE_MARKDOWN,
  locale = "zh-CN",
}: {
  markdown?: string;
  locale?: "en" | "zh-CN";
} = {}) {
  window.localStorage.setItem("muse.locale", locale);
  const onChange = vi.fn();
  const onSave = vi.fn();
  render(
    <LocaleProvider>
      <DocumentEditor
        documentKey="HEARTBEAT.md"
        revision={0}
        title="HEARTBEAT.md"
        description="Daily heartbeat checklist"
        value={markdown}
        dirty
        saving={false}
        onChange={onChange}
        onSave={onSave}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    </LocaleProvider>,
  );
  return { onChange, onSave };
}

function buildLongMarkdown(): string {
  const filler = Array.from(
    { length: 36 },
    (_, index) => `Filler paragraph ${index + 1}.`,
  ).join("\n\n");
  return [
    "# Top Heading",
    "",
    filler,
    "",
    "## Lower Section",
    "",
    "Lower section body.",
    "",
    "### Deep Target",
    "",
    "Deep target body.",
    "",
    "## Final Section",
    "",
    "Final body.",
  ].join("\n");
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function LocaleSwitchHarness() {
  const { setLocale } = useI18n();
  return (
    <>
      <button
        type="button"
        data-testid="switch-locale-en"
        onClick={() => setLocale("en")}
      >
        EN
      </button>
      <DocumentEditor
        documentKey="HEARTBEAT.md"
        revision={0}
        title="HEARTBEAT.md"
        description="Daily heartbeat checklist"
        value={FENCED_OUTLINE_MARKDOWN}
        dirty
        saving={false}
        onChange={() => undefined}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    </>
  );
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
});

describe("Ticket 02 v10 DocumentEditor outline (TOC) and locale cleanup", () => {
  it("lists H1-H3 headings in the outline popover and excludes fenced code lines", async () => {
    renderDocumentEditor();
    const toggle = screen.getByTestId("document-toggle-outline");
    expect(toggle.getAttribute("aria-label")).toBe("文档大纲");
    fireEvent.click(toggle);

    const items = await screen.findAllByTestId("document-outline-item");
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      "Release Plan",
      "Rollout",
      "Canary",
      "Verification",
    ]);
    expect(items.map((item) => item.getAttribute("data-level"))).toEqual([
      "1",
      "2",
      "3",
      "2",
    ]);
    const popover = screen.getByTestId("document-outline-popover");
    expect(popover.textContent).not.toContain("fake-code-comment");
    expect(popover.textContent).not.toContain("fake nested comment");
    expect(items[0]?.getAttribute("data-level")).toBe("1");
    expect(items[1]?.className).not.toBe(items[2]?.className);

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows an empty outline state when the document has no H1-H3 headings", async () => {
    renderDocumentEditor({
      markdown: "Just a paragraph.\n\n```md\n# hidden heading\n```",
    });
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const empty = await screen.findByTestId("document-outline-empty");
    expect(empty.textContent).toContain("此文档暂无标题");
    expect(screen.queryAllByTestId("document-outline-item")).toHaveLength(0);
    expect(screen.queryByText("hidden heading")).toBeNull();
  });

  it("jumps to a heading in visual mode, focusing it smoothly and closing the popover", async () => {
    renderDocumentEditor({ markdown: buildLongMarkdown() });
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const items = await screen.findAllByTestId("document-outline-item");
    expect(items).toHaveLength(4);
    const deep = items.find(
      (item) => item.textContent?.trim() === "Deep Target",
    );
    expect(deep).toBeTruthy();
    fireEvent.click(deep!);

    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );
    const surface = screen.getByTestId("document-editor-content");
    const heading = Array.from(surface.querySelectorAll("h3")).find(
      (element) => element.textContent === "Deep Target",
    );
    expect(heading).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading?.getAttribute("tabindex")).toBe("-1");
    await waitFor(() => expect(window.scrollY).toBeGreaterThan(0), {
      timeout: 3000,
    });
  });

  it("disambiguates duplicate heading titles by occurrence in visual mode", async () => {
    const markdown = [
      "# Notes",
      "",
      "Intro",
      "",
      "## Notes",
      "",
      "Middle",
      "",
      "## Notes",
      "",
      "End",
    ].join("\n");
    renderDocumentEditor({ markdown });
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const items = await screen.findAllByTestId("document-outline-item");
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.getAttribute("data-heading-id"))).toEqual([
      "notes",
      "notes-2",
      "notes-3",
    ]);
    fireEvent.click(items[2]!);
    const surface = screen.getByTestId("document-editor-content");
    const headings = Array.from(surface.querySelectorAll("h2"));
    expect(headings).toHaveLength(2);
    await waitFor(() => expect(document.activeElement).toBe(headings[1]));
  });

  it("selects and scrolls to the heading line in source mode", async () => {
    const markdown = buildLongMarkdown();
    renderDocumentEditor({ markdown });
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const textarea = screen.getByTestId(
      "document-source",
    ) as HTMLTextAreaElement;
    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const items = await screen.findAllByTestId("document-outline-item");
    const deep = items.find(
      (item) => item.textContent?.trim() === "Deep Target",
    );
    expect(deep).toBeTruthy();
    fireEvent.click(deep!);

    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );
    const lines = markdown.split("\n");
    const lineIndex = lines.findIndex((line) =>
      line.startsWith("### Deep Target"),
    );
    const start = lines
      .slice(0, lineIndex)
      .reduce((sum, line) => sum + line.length + 1, 0);
    await waitFor(() => expect(document.activeElement).toBe(textarea));
    expect(textarea.selectionStart).toBe(start);
    expect(textarea.selectionEnd).toBe(start + lines[lineIndex]!.length);
    expect(textarea.scrollTop).toBeGreaterThan(0);
  });

  it("renders complete Simplified Chinese labels, then switches to English with zero Chinese leakage", async () => {
    render(
      <LocaleProvider>
        <LocaleSwitchHarness />
      </LocaleProvider>,
    );

    expect(
      screen.getByTestId("document-back").getAttribute("aria-label"),
    ).toBe("返回系统文件");
    expect(
      screen
        .getByTestId("document-toggle-side-chat")
        .getAttribute("aria-label"),
    ).toBe("打开并排聊天");
    expect(
      screen
        .getByTestId("document-toggle-outline")
        .getAttribute("aria-label"),
    ).toBe("文档大纲");
    expect(screen.getByTestId("document-save-status").textContent).toBe(
      "未保存",
    );
    expect(
      screen
        .getByTestId("document-toolbar-bold")
        .getAttribute("aria-label"),
    ).toBe("粗体");
    expect(
      screen
        .getByTestId("document-toolbar-italic")
        .getAttribute("aria-label"),
    ).toBe("斜体");
    expect(
      screen.getByTestId("document-toolbar-ul").getAttribute("aria-label"),
    ).toBe("无序列表");
    expect(
      screen.getByTestId("document-toolbar-ol").getAttribute("aria-label"),
    ).toBe("有序列表");
    expect(
      screen.getByTestId("document-save-button").getAttribute("aria-label"),
    ).toBe("保存");
    expect(
      screen.getByTestId("document-save-button").getAttribute("title"),
    ).toBe("保存 (⌘S)");
    expect(
      screen.getByTestId("document-more-menu").getAttribute("aria-label"),
    ).toBe("更多操作");
    expect(
      screen.getByTestId("document-close").getAttribute("aria-label"),
    ).toBe("关闭");
    expect(screen.getByTestId("document-about").textContent).toContain(
      "关于此文件。",
    );

    fireEvent.click(screen.getByTestId("document-more-menu"));
    await waitFor(() =>
      expect(screen.getByTestId("document-menu-source")).toBeTruthy(),
    );
    expect(screen.getByTestId("document-menu-source").textContent).toContain(
      "查看源代码",
    );
    expect(screen.getByTestId("document-menu-copy").textContent).toContain(
      "复制",
    );
    expect(screen.getByTestId("document-menu-download").textContent).toContain(
      "下载",
    );
    expect(screen.getByTestId("document-menu-pdf").textContent).toContain(
      "下载为 PDF",
    );
    expect(screen.getByTestId("document-menu-print").textContent).toContain(
      "打印",
    );
    expect(screen.getByTestId("document-menu-save").textContent).toContain(
      "保存",
    );
    expect(screen.getByTestId("document-menu-revert").textContent).toContain(
      "还原",
    );
    expect(screen.getByTestId("document-menu-delete").textContent).toContain(
      "删除",
    );

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    const header = screen.getByTestId("document-editor-header");
    expect(header.textContent ?? "").not.toMatch(CJK_RE);
    expect(screen.getByTestId("document-about").textContent).not.toMatch(
      CJK_RE,
    );
    expect(
      screen.getByTestId("document-back").getAttribute("aria-label"),
    ).toBe("Back to system files");
    expect(
      screen
        .getByTestId("document-toggle-side-chat")
        .getAttribute("aria-label"),
    ).toBe("Open side chat");
    expect(
      screen
        .getByTestId("document-toggle-outline")
        .getAttribute("aria-label"),
    ).toBe("Document outline");
    expect(screen.getByTestId("document-save-status").textContent).toBe(
      "Unsaved",
    );
    expect(
      screen
        .getByTestId("document-toolbar-bold")
        .getAttribute("aria-label"),
    ).toBe("Bold");
    expect(
      screen
        .getByTestId("document-toolbar-italic")
        .getAttribute("aria-label"),
    ).toBe("Italic");
    expect(
      screen.getByTestId("document-toolbar-ul").getAttribute("aria-label"),
    ).toBe("Bulleted list");
    expect(
      screen.getByTestId("document-toolbar-ol").getAttribute("aria-label"),
    ).toBe("Numbered list");
    expect(
      screen.getByTestId("document-save-button").getAttribute("aria-label"),
    ).toBe("Save");
    expect(
      screen.getByTestId("document-save-button").getAttribute("title"),
    ).toBe("Save (⌘S)");
    expect(
      screen.getByTestId("document-more-menu").getAttribute("aria-label"),
    ).toBe("More actions");
    expect(
      screen.getByTestId("document-close").getAttribute("aria-label"),
    ).toBe("Close");
    expect(screen.getByTestId("document-about").textContent).toContain(
      "About this file.",
    );

    fireEvent.click(screen.getByTestId("document-more-menu"));
    await waitFor(() =>
      expect(screen.getByTestId("document-menu-source")).toBeTruthy(),
    );
    expect(screen.getByTestId("document-menu-source").textContent).toContain(
      "View source",
    );
    expect(screen.getByTestId("document-menu-copy").textContent).toContain(
      "Copy",
    );
    expect(screen.getByTestId("document-menu-download").textContent).toContain(
      "Download",
    );
    expect(screen.getByTestId("document-menu-pdf").textContent).toContain(
      "Download as PDF",
    );
    expect(screen.getByTestId("document-menu-print").textContent).toContain(
      "Print",
    );
    expect(screen.getByTestId("document-menu-save").textContent).toContain(
      "Save",
    );
    expect(screen.getByTestId("document-menu-revert").textContent).toContain(
      "Revert",
    );
    expect(screen.getByTestId("document-menu-delete").textContent).toContain(
      "Delete",
    );
    for (const item of document.querySelectorAll(
      '[data-testid^="document-menu-"]',
    )) {
      expect(item.textContent ?? "").not.toMatch(CJK_RE);
    }

    fireEvent.click(screen.getByTestId("document-toggle-outline"));
    const popover = await screen.findByTestId("document-outline-popover");
    expect(popover.getAttribute("aria-label")).toBe("Document outline");
    expect(popover.textContent ?? "").not.toMatch(CJK_RE);
  });

  it("toggles the outline closed on a real pointerdown + click without immediately reopening, and closes on menu or source switch", async () => {
    renderDocumentEditor();
    const toggle = screen.getByTestId("document-toggle-outline");
    fireEvent.pointerDown(toggle);
    fireEvent.click(toggle);
    await screen.findByTestId("document-outline-popover");

    fireEvent.pointerDown(toggle);
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );

    fireEvent.click(toggle);
    await screen.findByTestId("document-outline-popover");
    fireEvent.click(screen.getByTestId("document-more-menu"));
    await waitFor(() =>
      expect(screen.queryByTestId("document-outline-popover")).toBeNull(),
    );
  });

  it("jumps accurately with blockquoted headings, slug collisions, snake_case code, closing hashes, and images", async () => {
    const markdown = [
      "> # Quoted Heading",
      "",
      "# Foo-Bar",
      "",
      "## Foo Bar",
      "",
      "## Use `sandbox_run_command` helper",
      "",
      "## Title ##",
      "",
      "### ![Alt](https://example.com/a.png) Logo",
    ].join("\n");
    renderDocumentEditor({ markdown });
    const surface = screen.getByTestId("document-editor-content");
    const realHeadings = Array.from(
      surface.querySelectorAll("h1,h2,h3"),
    ).filter((element) => !element.closest("blockquote"));

    const selectItem = async (label: string) => {
      fireEvent.click(screen.getByTestId("document-toggle-outline"));
      const items = await screen.findAllByTestId("document-outline-item");
      const item = items.find((el) => el.textContent?.trim() === label);
      expect(item, `outline item ${label}`).toBeTruthy();
      fireEvent.click(item!);
    };

    await selectItem("Foo Bar");
    await waitFor(() => expect(document.activeElement).toBe(realHeadings[1]));

    await selectItem("Use sandbox_run_command helper");
    await waitFor(() => expect(document.activeElement).toBe(realHeadings[2]));

    await selectItem("Title");
    await waitFor(() => expect(document.activeElement).toBe(realHeadings[3]));

    await selectItem("Alt Logo");
    await waitFor(() => expect(document.activeElement).toBe(realHeadings[4]));
  });
});
