import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildHtmlPasteFragment,
  buildPlainTextFragment,
  findTopLevelBlock,
  getEditorRange,
  insertSanitizedFragment,
  isInsideCodeBlock,
  isInsideInlineBlock,
  isMeaningfulBlock,
} from "../src/lib/document-surface-selection";
import {
  encodeMarkdownUrlParens,
  escapeInlineTextLinkSyntax,
  escapeMarkdownBrackets,
  serializeTableMarkdown,
  stripHtmlFallback,
} from "../src/lib/html-to-markdown-helpers";
import { htmlToMarkdown } from "../src/lib/markdown-editor";

function mountEditor(html: string): HTMLDivElement {
  const editor = document.createElement("div");
  editor.innerHTML = html;
  document.body.appendChild(editor);
  return editor;
}

function placeSelectionRange(
  node: Node,
  offset: number,
): Selection {
  const selection = window.getSelection();
  if (!selection) throw new Error("Selection API unavailable");
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return selection;
}

afterEach(() => {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v26 Slice 1: html-to-markdown-helpers", () => {
  it("escapes Markdown brackets, inline link syntax, URL parentheses, and fallback HTML", () => {
    expect(escapeMarkdownBrackets("a[b]c")).toBe("a\\[b\\]c");
    expect(escapeInlineTextLinkSyntax("[x](y) and [z]")).toBe(
      "\\[x\\](y) and [z]",
    );
    expect(encodeMarkdownUrlParens("https://example.com/a(b)c")).toBe(
      "https://example.com/a%28b%29c",
    );
    expect(
      stripHtmlFallback(
        "<p>Hi <strong>there</strong><script>evil()</script>&amp;ok</p>",
      ),
    ).toBe("Hi there&ok");
  });

  it("serializes aligned table rows with escaped pipe cells", () => {
    const markdown = serializeTableMarkdown({
      headerCells: ["Name", "Note"],
      alignments: ["left", "right"],
      bodyRows: [["A | B", "done"]],
    });
    expect(markdown).toBe(
      "| Name | Note |\n| :--- | ---: |\n| A \\| B | done |",
    );
  });
});

describe("Ticket 02 v26 Slice 1: htmlToMarkdown tables, links, images, and sanitization", () => {
  it("serializes tables with alignment markers and escaped cells", () => {
    const markdown = htmlToMarkdown(
      '<table><thead><tr><th align="left">Name</th><th align="center">Score</th><th align="right">Note</th></tr></thead><tbody><tr><td>A | B</td><td><strong>1</strong></td><td><a href="https://example.com/x">link</a></td></tr></tbody></table>',
    );
    expect(markdown).toBe(
      "| Name | Score | Note |\n| :--- | :---: | ---: |\n| A \\| B | **1** | [link](https://example.com/x) |",
    );
  });

  it("encodes links and images while escaping brackets and parentheses", () => {
    expect(
      htmlToMarkdown(
        '<p><a href="https://en.wikipedia.org/wiki/Foo_(bar)">Wiki [x]</a> and <img src="https://example.com/a(1).png" alt="A [b]"></p>',
      ),
    ).toBe(
      "[Wiki \\[x\\]](https://en.wikipedia.org/wiki/Foo_%28bar%29) and ![A \\[b\\]](https://example.com/a%281%29.png)",
    );
    expect(
      htmlToMarkdown('<a href="mailto:owner@example.com">Mail</a>'),
    ).toBe("[Mail](mailto:owner@example.com)");
  });

  it("drops dangerous elements and neutralizes unsafe link and image URLs", () => {
    expect(
      htmlToMarkdown(
        '<div><script>alert(1)</script><style>p{}</style><iframe src="https://evil.example">frame</iframe><svg><text>svg</text></svg><template>tpl</template><noscript>ns</noscript><object>obj</object><embed><p>Safe <strong>bold</strong></p></div>',
      ),
    ).toBe("Safe **bold**");
    expect(
      htmlToMarkdown(
        '<p><a href="javascript:alert(1)">bad-link</a> <a href="data:text/html,hi">data-link</a> <img src="data:image/svg+xml,<svg/>" alt="bad-image"> <img src="javascript:alert(2)" alt="js-image"></p>',
      ),
    ).toBe("bad-link data-link bad-image js-image");
  });
});

describe("Ticket 02 v26 Slice 2: document-surface-selection helpers", () => {
  it("classifies meaningful, inline, code, and top-level block nodes", () => {
    const editor = mountEditor(
      '<p>Alpha <strong>Beta</strong></p><pre><code>const x = 1;</code></pre><p><br></p>',
    );
    const paragraph = editor.children.item(0);
    const strong = editor.querySelector("strong");
    const code = editor.querySelector("code");
    const brParagraph = editor.children.item(2);
    const strongText = strong?.firstChild;
    const codeText = code?.firstChild;
    if (!paragraph || !strong || !code || !brParagraph || !strongText || !codeText) {
      throw new Error("fixture elements missing");
    }

    expect(isMeaningfulBlock(paragraph)).toBe(true);
    expect(isMeaningfulBlock(brParagraph)).toBe(true);
    expect(isMeaningfulBlock(document.createElement("p"))).toBe(false);
    const imageBlock = document.createElement("p");
    imageBlock.appendChild(document.createElement("img"));
    expect(isMeaningfulBlock(imageBlock)).toBe(true);

    expect(isInsideInlineBlock(strongText, editor)).toBe(true);
    expect(isInsideInlineBlock(codeText, editor)).toBe(false);
    expect(isInsideInlineBlock(editor, editor)).toBe(false);
    expect(isInsideCodeBlock(codeText, editor)).toBe(true);
    expect(isInsideCodeBlock(strongText, editor)).toBe(false);

    expect(findTopLevelBlock(strongText, editor)).toBe(paragraph);
    expect(findTopLevelBlock(paragraph, editor)).toBe(paragraph);
    expect(findTopLevelBlock(editor, editor)).toBeNull();
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    expect(findTopLevelBlock(outside, editor)).toBeNull();
  });

  it("returns an editor-scoped range only when both endpoints live inside the editor", () => {
    const editor = mountEditor("<p>Inside</p>");
    const outside = document.createElement("p");
    outside.textContent = "Outside";
    document.body.appendChild(outside);
    const insideText = editor.querySelector("p")?.firstChild;
    const outsideText = outside.firstChild;
    if (!insideText || !outsideText) throw new Error("fixture text missing");

    const selection = placeSelectionRange(insideText, 3);
    const range = getEditorRange(editor, selection);
    expect(range).not.toBeNull();
    expect(range?.startContainer).toBe(insideText);
    expect(range?.startOffset).toBe(3);

    placeSelectionRange(outsideText, 1);
    expect(getEditorRange(editor, window.getSelection())).toBeNull();
    expect(getEditorRange(editor, null)).toBeNull();
  });

  it("builds sanitized HTML fragments with paragraph unwrapping and block detection", () => {
    const unwrapped = buildHtmlPasteFragment(
      "<p><strong>world</strong></p>",
      true,
    );
    expect(unwrapped.isBlockInsert).toBe(false);
    expect(unwrapped.fragment.querySelector("p")).toBeNull();
    expect(unwrapped.fragment.firstElementChild?.tagName).toBe("STRONG");

    const blocks = buildHtmlPasteFragment("<h2>Title</h2><p>Body</p>", false);
    expect(blocks.isBlockInsert).toBe(true);
    expect(blocks.fragment.querySelector("h2")?.textContent).toBe("Title");
    expect(blocks.fragment.querySelector("p")?.textContent).toBe("Body");

    const empty = buildHtmlPasteFragment("", true);
    expect(empty.isBlockInsert).toBe(false);
    expect(empty.fragment.hasChildNodes()).toBe(false);
  });

  it("builds plain-text fragments for paragraphs, line breaks, and code blocks", () => {
    const paragraphs = buildPlainTextFragment(
      "First line\nstill first\n\nSecond",
      true,
    );
    expect(paragraphs.isBlockInsert).toBe(true);
    const rendered = paragraphs.fragment.querySelectorAll("p");
    expect(rendered.length).toBe(2);
    expect(rendered[0]?.innerHTML).toBe("First line<br>still first");
    expect(rendered[1]?.textContent).toBe("Second");

    const unwrapped = buildPlainTextFragment("line1\nline2", false);
    expect(unwrapped.isBlockInsert).toBe(false);
    expect(unwrapped.fragment.querySelector("br")).not.toBeNull();
    expect(unwrapped.fragment.childNodes.length).toBe(3);

    const code = buildPlainTextFragment("line1\r\nline2", true, true);
    expect(code.isBlockInsert).toBe(false);
    expect(code.fragment.textContent).toBe("line1\nline2");
    expect(code.fragment.querySelector("br")).toBeNull();
  });

  it("inserts inline fragments at the caret and appends fragments without a selection", () => {
    const editor = mountEditor("<p>Hello </p>");
    const paragraph = editor.querySelector("p");
    const text = paragraph?.firstChild;
    if (!paragraph || !text) throw new Error("fixture missing");
    const selection = placeSelectionRange(
      text,
      text.textContent?.length ?? 0,
    );
    const inline = buildPlainTextFragment("world", false);
    insertSanitizedFragment(
      editor,
      inline.fragment,
      inline.isBlockInsert,
      selection,
    );
    expect(editor.querySelector("p")?.textContent).toBe("Hello world");
    expect(selection.rangeCount).toBe(1);
    expect(selection.isCollapsed).toBe(true);

    const appended = buildPlainTextFragment("tail", false);
    insertSanitizedFragment(
      editor,
      appended.fragment,
      appended.isBlockInsert,
      null,
    );
    expect(editor.lastChild?.textContent).toBe("tail");
  });

  it("splits a top-level block when inserting a block fragment mid-block", () => {
    const editor = mountEditor("<p>Alpha Beta</p>");
    const paragraph = editor.querySelector("p");
    const text = paragraph?.firstChild;
    if (!paragraph || !text) throw new Error("fixture missing");
    const selection = placeSelectionRange(text, 6);
    const block = buildHtmlPasteFragment("<h2>Title</h2>", false);
    insertSanitizedFragment(
      editor,
      block.fragment,
      block.isBlockInsert,
      selection,
    );
    expect([...editor.children].map((child) => child.tagName)).toEqual([
      "P",
      "H2",
      "P",
    ]);
    expect(editor.children.item(0)?.textContent).toBe("Alpha ");
    expect(editor.children.item(1)?.textContent).toBe("Title");
    expect(editor.children.item(2)?.textContent).toBe("Beta");
  });
});
