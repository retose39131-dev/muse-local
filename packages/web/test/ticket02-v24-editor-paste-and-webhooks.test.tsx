import { createRef, type FormEvent, type ReactNode } from "react";
import { act, cleanup, createEvent, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebhookDto } from "@muse/shared";
import { DocumentEditableSurface } from "../src/components/common/document-editable-surface";
import { useNotificationWebhooks, type NotificationNotice } from "../src/hooks/use-notification-webhooks";
import { api } from "../src/lib/api";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";
import {
  htmlToMarkdown,
  markdownToHtml,
  sanitizeMarkdownImageUrl as editorSanitizeMarkdownImageUrl,
  sanitizeMarkdownUrl as editorSanitizeMarkdownUrl,
} from "../src/lib/markdown-editor";
import {
  sanitizeMarkdownImageUrl,
  sanitizeMarkdownUrl,
} from "../src/lib/markdown-url";

interface XssWindow extends Window {
  __xss?: number;
}

const CJK_RE = /[\u3400-\u9fff]/;

const SAMPLE_WEBHOOK: WebhookDto = {
  id: "wh-1",
  name: "Primary Hook",
  url: "https://hooks.example/primary",
  enabled: true,
  template: null,
  headerNames: [],
  createdAt: "2026-12-30T00:00:00.000Z",
  updatedAt: "2026-12-30T00:00:00.000Z",
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeLocaleWrapper() {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <LocaleProvider>{children}</LocaleProvider>;
  };
}

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

function makeClipboardData(values: Record<string, string>) {
  return {
    getData: (type: string) => values[type] ?? "",
  };
}

function placeCaretAtEnd(element: Node) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.getSelection()?.removeAllRanges();
  delete (window as XssWindow).__xss;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ticket 02 v24 Slice 1: shared zero-dependency markdown-url module", () => {
  it("re-exports sanitizeMarkdownUrl and sanitizeMarkdownImageUrl identically from markdown-editor.ts", () => {
    expect(editorSanitizeMarkdownUrl).toBe(sanitizeMarkdownUrl);
    expect(editorSanitizeMarkdownImageUrl).toBe(sanitizeMarkdownImageUrl);
  });

  it("accepts safe links and rejects control chars, whitespace, protocol-relative, and unsafe schemes", () => {
    expect(sanitizeMarkdownUrl("http://example.com")).toBe("http://example.com");
    expect(sanitizeMarkdownUrl("https://example.com/ok?a=1&b=2")).toBe(
      "https://example.com/ok?a=1&b=2",
    );
    expect(sanitizeMarkdownUrl("mailto:owner@example.com")).toBe(
      "mailto:owner@example.com",
    );
    expect(sanitizeMarkdownUrl("/docs")).toBe("/docs");
    expect(sanitizeMarkdownUrl("./a.md")).toBe("./a.md");
    expect(sanitizeMarkdownUrl("../a.md")).toBe("../a.md");
    expect(sanitizeMarkdownUrl("#sec")).toBe("#sec");

    const rejected = [
      "",
      "   ",
      "\u0000https://evil.com",
      "https://evil.com\u001f/x",
      "https://evil.com\u007f/x",
      "https://evil.com/\uE000HTML0\uE001",
      "https://evil.com/\uE001",
      "https://evil.com/a b",
      "ht\ttp://evil.com",
      "//evil.com/path",
      "/\\evil.com/path",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "blob:https://example.com/1",
      "mailto:",
      "mailto://evil.com",
      "https://",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownUrl(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it("rejects mailto: and fragment URLs in sanitizeMarkdownImageUrl", () => {
    expect(sanitizeMarkdownImageUrl("https://example.com/a.png")).toBe(
      "https://example.com/a.png",
    );
    expect(sanitizeMarkdownImageUrl("http://example.com/a.jpg")).toBe(
      "http://example.com/a.jpg",
    );
    expect(sanitizeMarkdownImageUrl("/assets/logo.png")).toBe(
      "/assets/logo.png",
    );
    expect(sanitizeMarkdownImageUrl("./a.png")).toBe("./a.png");
    expect(sanitizeMarkdownImageUrl("../a.png")).toBe("../a.png");

    const rejected = [
      "mailto:owner@example.com",
      "#sec",
      "//evil.com/x.png",
      "/\\evil.com/x.png",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg/>",
      "https://evil.com/\uE000HTML0\uE001",
      "https://evil.com/a b.png",
      "https://",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownImageUrl(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe("Ticket 02 v24 Slice 2: htmlToMarkdown inert DOMParser and sanitization", () => {
  it("parses HTML inertly via DOMParser without calling document.createElement('div') or executing handlers", () => {
    const createElementSpy = vi.spyOn(document, "createElement");
    const markdown = htmlToMarkdown(
      '<img src="https://example.com/p.png" alt="pic" onerror="window.__xss=1"><p>safe</p>',
    );
    expect(createElementSpy).not.toHaveBeenCalledWith("div");
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(markdown).toBe("![pic](https://example.com/p.png)\n\nsafe");
  });

  it("falls back safely when DOMParser is unavailable without leaking scripts or unsafe URLs", () => {
    vi.stubGlobal("DOMParser", undefined);
    const createElementSpy = vi.spyOn(document, "createElement");
    const markdown = htmlToMarkdown(
      '<script>window.__xss=9</script><a href="javascript:alert(1)">bad</a> <a href="https://example.com/ok">ok</a>',
    );
    expect(createElementSpy).not.toHaveBeenCalledWith("div");
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(markdown).toBe("bad [ok](https://example.com/ok)");
  });

  it("drops dangerous and non-content elements across block, inline, list, table, blockquote, and pre contexts", () => {
    const droppedSamples = [
      "<script>alert(1)</script>",
      "<style>body{display:none}</style>",
      "<noscript>turn on js</noscript>",
      '<iframe src="https://evil.com">fallback</iframe>',
      '<object data="evil.swf">obj</object>',
      '<embed src="evil.swf">',
      "<svg><script>evil()</script><text>svgtxt</text></svg>",
      "<template><p>tpl</p></template>",
    ];
    for (const sample of droppedSamples) {
      expect(htmlToMarkdown(sample), sample).toBe("");
      expect(htmlToMarkdown(`<p>a${sample}b</p>`), `inline ${sample}`).toBe("ab");
      expect(htmlToMarkdown(`<ul><li>item</li>${sample}</ul>`), `ul ${sample}`).toBe(
        "- item",
      );
      expect(htmlToMarkdown(`<ol><li>first</li>${sample}</ol>`), `ol ${sample}`).toBe(
        "1. first",
      );
      expect(
        htmlToMarkdown(`<blockquote>${sample}<p>quote</p></blockquote>`),
        `blockquote ${sample}`,
      ).toBe("> quote");
      expect(
        htmlToMarkdown(
          `<table><thead><tr><th>H</th>${sample}</tr></thead><tbody><tr><td>V</td>${sample}</tr></tbody></table>`,
        ),
        `table ${sample}`,
      ).toBe("| H |\n| --- |\n| V |");
    }
    expect(
      htmlToMarkdown("<pre><code><script>evil()</script>safe</code></pre>"),
    ).toBe("```\nsafe\n```");
    expect(
      htmlToMarkdown("<pre><code>&lt;script&gt;const a = 1;&lt;/script&gt;</code></pre>"),
    ).toBe("```\n<script>const a = 1;</script>\n```");
  });

  it("sanitizes img src values and degrades unsafe images to alt text", () => {
    expect(htmlToMarkdown('<img src="https://example.com/a.png" alt="ok">')).toBe(
      "![ok](https://example.com/a.png)",
    );
    expect(htmlToMarkdown('<img src="http://example.com/a.jpg" alt="http">')).toBe(
      "![http](http://example.com/a.jpg)",
    );
    expect(htmlToMarkdown('<img src="/assets/logo.png" alt="rel">')).toBe(
      "![rel](/assets/logo.png)",
    );
    expect(htmlToMarkdown('<img src="./a.png" alt="dot">')).toBe("![dot](./a.png)");
    expect(htmlToMarkdown('<img src="../a.png" alt="up">')).toBe("![up](../a.png)");

    expect(htmlToMarkdown('<img src="javascript:alert(1)" alt="jsimg">')).toBe(
      "jsimg",
    );
    expect(
      htmlToMarkdown('<img src="data:image/svg+xml,<svg/>" alt="dataimg">'),
    ).toBe("dataimg");
    expect(htmlToMarkdown('<img src="mailto:evil@example.com" alt="mailimg">')).toBe(
      "mailimg",
    );
    expect(htmlToMarkdown('<img src="//evil.com/x.png" alt="proto">')).toBe(
      "proto",
    );
    expect(htmlToMarkdown('<img src="/\\evil.com/x.png" alt="slash">')).toBe(
      "slash",
    );
    expect(htmlToMarkdown('<img src=x onerror="window.__xss=1">')).toBe("");
    expect((window as XssWindow).__xss).toBeUndefined();
  });

  it("sanitizes anchor href values while preserving safe links including nested formatting", () => {
    expect(htmlToMarkdown('<a href="https://example.com/ok">ok</a>')).toBe(
      "[ok](https://example.com/ok)",
    );
    expect(htmlToMarkdown('<a href="http://example.com">http</a>')).toBe(
      "[http](http://example.com)",
    );
    expect(htmlToMarkdown('<a href="mailto:owner@example.com">mail</a>')).toBe(
      "[mail](mailto:owner@example.com)",
    );
    expect(htmlToMarkdown('<a href="/docs">docs</a>')).toBe("[docs](/docs)");
    expect(htmlToMarkdown('<a href="./a.md">dot</a>')).toBe("[dot](./a.md)");
    expect(htmlToMarkdown('<a href="../a.md">up</a>')).toBe("[up](../a.md)");
    expect(htmlToMarkdown('<a href="#sec">sec</a>')).toBe("[sec](#sec)");
    expect(htmlToMarkdown('<a href="https://example.com/b"><strong>ok</strong></a>')).toBe(
      "[**ok**](https://example.com/b)",
    );

    expect(htmlToMarkdown('<a href="javascript:alert(1)">bad</a>')).toBe("bad");
    expect(htmlToMarkdown('<a href="JaVaScRiPt:alert(1)">mixed</a>')).toBe("mixed");
    expect(htmlToMarkdown('<a href="data:text/html,hi">data</a>')).toBe("data");
    expect(htmlToMarkdown('<a href="//evil.com">proto</a>')).toBe("proto");
    expect(htmlToMarkdown('<a href="/\\evil.com">slash</a>')).toBe("slash");
    expect(htmlToMarkdown('<a href="ht\ttp://evil.com">ctrl</a>')).toBe("ctrl");
    expect(htmlToMarkdown('<a href="https://evil.com/a b">space</a>')).toBe("space");
    expect(htmlToMarkdown("<a>nohref</a>")).toBe("nohref");
  });

  it("neutralizes composite malicious HTML payloads cleanly on one inline line", () => {
    const markdown = htmlToMarkdown(
      '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><a href="javascript:alert(1)">bad</a> <a href="https://example.com/ok">ok</a>',
    );
    expect(markdown).toBe("bad [ok](https://example.com/ok)");
    expect((window as XssWindow).__xss).toBeUndefined();
  });

  it("physically removes dropped subtrees before pre/table queries so svg and noscript never leak", () => {
    expect(
      htmlToMarkdown("<pre><svg><foreignObject><code>LEAKED_SVG</code></foreignObject></svg></pre>"),
    ).toBe("");
    expect(
      htmlToMarkdown("<pre><noscript><code>LEAKED_NOSCRIPT</code></noscript></pre>"),
    ).toBe("");
    expect(
      htmlToMarkdown(
        "<table><thead><tr><th>H</th></tr></thead><tbody><tr><td><noscript><table><tbody><tr><td>LEAKED_TABLE_NOSCRIPT</td></tr></tbody></table></noscript>V</td></tr></tbody></table>",
      ),
    ).toBe("| H |\n| --- |\n| V |");
    expect(
      htmlToMarkdown(
        "<table><thead><tr><th>H</th></tr></thead><tbody><tr><td><svg><foreignObject><table><tbody><tr><td>LEAKED_TABLE_SVG</td></tr></tbody></table></foreignObject></svg>V</td></tr></tbody></table>",
      ),
    ).toBe("| H |\n| --- |\n| V |");
  });

  it("does not duplicate the first row on headerless tables without thead", () => {
    expect(
      htmlToMarkdown("<table><tr><td>H1</td><td>H2</td></tr><tr><td>V1</td><td>V2</td></tr></table>"),
    ).toBe("| H1 | H2 |\n| --- | --- |\n| V1 | V2 |");
  });

  it("blocks Markdown link/image/fence syntax injection across htmlToMarkdown -> markdownToHtml roundtrip", () => {
    const imgRoundtrip = markdownToHtml(
      htmlToMarkdown(
        '<img src="javascript:alert(1)" alt="![track](https://evil.example/pixel.png)">',
      ),
    );
    const imgDoc = new DOMParser().parseFromString(imgRoundtrip, "text/html");
    expect(imgDoc.querySelectorAll("img")).toHaveLength(0);
    expect(imgDoc.querySelectorAll("a")).toHaveLength(0);
    expect(imgDoc.body.textContent).toContain("![track](https://evil.example/pixel.png)");

    const badLinkRoundtrip = markdownToHtml(
      htmlToMarkdown('<a href="javascript:alert(1)">[phish](https://evil.example)</a>'),
    );
    const badLinkDoc = new DOMParser().parseFromString(badLinkRoundtrip, "text/html");
    expect(badLinkDoc.querySelectorAll("a")).toHaveLength(0);
    expect(badLinkDoc.body.textContent).toContain("[phish](https://evil.example)");

    const hijackRoundtrip = markdownToHtml(
      htmlToMarkdown('<a href="https://good.example">click](https://evil.example)</a>'),
    );
    const hijackDoc = new DOMParser().parseFromString(hijackRoundtrip, "text/html");
    const anchors = [...hijackDoc.querySelectorAll("a")];
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.getAttribute("href")).toBe("https://good.example");
    expect(anchors[0]?.textContent).toBe("click](https://evil.example)");

    const parensRoundtrip = markdownToHtml(
      htmlToMarkdown('<a href="https://en.wikipedia.org/wiki/Foo_(bar)">wiki</a>'),
    );
    const parensDoc = new DOMParser().parseFromString(parensRoundtrip, "text/html");
    expect(parensDoc.querySelector("a")?.getAttribute("href")).toBe(
      "https://en.wikipedia.org/wiki/Foo_%28bar%29",
    );

    const fencePayload =
      '<pre><code data-language="js\n```\n[evil](https://evil.example)\n```">safe();</code></pre>';
    const fenceRoundtrip = markdownToHtml(htmlToMarkdown(fencePayload));
    const fenceDoc = new DOMParser().parseFromString(fenceRoundtrip, "text/html");
    expect(fenceDoc.querySelectorAll("a")).toHaveLength(0);
    expect(fenceDoc.querySelector("pre code")?.textContent).toBe("safe();");

    const backtickCode = htmlToMarkdown("<pre><code>before\n```\nafter</code></pre>");
    const backtickDoc = new DOMParser().parseFromString(
      markdownToHtml(backtickCode),
      "text/html",
    );
    expect(backtickDoc.querySelector("pre code")?.textContent).toBe("before\n```\nafter");
  });

  it("fails closed without leaking raw HTML tags when neither DOMParser nor createHTMLDocument exists", () => {
    vi.stubGlobal("DOMParser", undefined);
    const descriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "implementation",
    );
    Object.defineProperty(document, "implementation", {
      configurable: true,
      value: undefined,
    });
    try {
      const output = htmlToMarkdown(
        '<script>window.__xss=99</script><img src=x onerror="window.__xss=100"><p>Safe &amp; sound</p>',
      );
      expect(output).toBe("Safe & sound");
      expect(output).not.toContain("<script");
      expect(output).not.toContain("onerror");
    } finally {
      if (descriptor) {
        Object.defineProperty(document, "implementation", descriptor);
      } else {
        delete (document as { implementation?: unknown }).implementation;
      }
    }
  });
});

describe("Ticket 02 v24 Slice 3: DocumentEditableSurface paste XSS sanitization", () => {
  it("prevents default raw paste, strips malicious HTML, keeps safe links, and notifies onInput and onSelectionChange", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Start </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={onSelectionChange}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const paragraph = surface.querySelector("p");
    expect(paragraph).not.toBeNull();
    placeCaretAtEnd(paragraph!);

    const pasteEvent = createEvent.paste(surface);
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: makeClipboardData({
        "text/html":
          '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><a href="javascript:alert(1)">bad</a> <a href="https://example.com/ok">ok</a>',
      }),
    });
    fireEvent(surface, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(surface.querySelector("p p")).toBeNull();

    const safeAnchor = surface.querySelector('a[href="https://example.com/ok"]');
    expect(safeAnchor?.textContent).toBe("ok");
    expect(surface.textContent).toContain("bad");
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onInput).toHaveBeenCalledWith("Start bad [ok](https://example.com/ok)");
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it("does not fall back to text/plain when text/html contains only malicious elements", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Safe</p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const pasteEvent = createEvent.paste(surface);
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: makeClipboardData({
        "text/html": '<script>window.__xss=42</script><iframe src="https://evil.com">x</iframe>',
        "text/plain": '<img src=x onerror="window.__xss=43">fallback text',
      }),
    });
    fireEvent(surface, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("iframe")).toBeNull();
    expect(surface.querySelector("img")).toBeNull();
    expect(surface.textContent).not.toContain("fallback text");
    expect(onInput).toHaveBeenCalledWith("Safe");
  });

  it("inserts text/plain safely as text nodes with line breaks when text/html is absent", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Line </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const paragraph = surface.querySelector("p");
    placeCaretAtEnd(paragraph!);

    const pasteEvent = createEvent.paste(surface);
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: makeClipboardData({
        "text/plain": '<img src=x onerror="window.__xss=3">\nline2',
      }),
    });
    fireEvent(surface, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("img")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.textContent).toContain('<img src=x onerror="window.__xss=3">');
    expect(surface.textContent).toContain("line2");
    expect(surface.querySelector("br")).not.toBeNull();
    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it("unwraps single-paragraph safe HTML inside an existing paragraph and preserves multi-block HTML structure", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Hello </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const paragraph = surface.querySelector("p");
    placeCaretAtEnd(paragraph!);

    const singleEvent = createEvent.paste(surface);
    Object.defineProperty(singleEvent, "clipboardData", {
      value: makeClipboardData({
        "text/html": "<p><strong>world</strong></p>",
      }),
    });
    fireEvent(surface, singleEvent);
    expect(surface.querySelector("p p")).toBeNull();
    expect(onInput).toHaveBeenLastCalledWith("Hello **world**");

    placeCaretAtEnd(surface.querySelector("p")!);
    const multiEvent = createEvent.paste(surface);
    Object.defineProperty(multiEvent, "clipboardData", {
      value: makeClipboardData({
        "text/html": "<h2>Title</h2><p>Body</p>",
      }),
    });
    fireEvent(surface, multiEvent);
    expect(surface.querySelector("h2")?.textContent).toBe("Title");
    expect(surface.querySelector("p h2")).toBeNull();
    expect(onInput).toHaveBeenLastCalledWith("Hello **world**\n\n## Title\n\nBody");
  });

  it("blocks paste without mutating DOM or calling onInput when readOnly is true", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    const onSelectionChange = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml="<p>Locked</p>"
        readOnly
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={onSelectionChange}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const pasteEvent = createEvent.paste(surface);
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: makeClipboardData({
        "text/html": "<p>Injected</p>",
      }),
    });
    fireEvent(surface, pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(surface.textContent).toBe("Locked");
    expect(onInput).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("intercepts onDrop to sanitize dropped HTML and blocks drop when readOnly is true", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    const { rerender } = render(
      <DocumentEditableSurface
        initialHtml="<p>Drop </p>"
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    placeCaretAtEnd(surface.querySelector("p")!);

    const dropEvent = createEvent.drop(surface);
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: makeClipboardData({
        "text/html":
          '<img src=x onerror="window.__xss=7"><script>window.__xss=8</script><a href="https://example.com/drop-ok">dropped</a>',
      }),
    });
    fireEvent(surface, dropEvent);

    expect(dropEvent.defaultPrevented).toBe(true);
    expect((window as XssWindow).__xss).toBeUndefined();
    expect(surface.querySelector("script")).toBeNull();
    expect(surface.querySelector("[onerror]")).toBeNull();
    expect(surface.querySelector('a[href="https://example.com/drop-ok"]')?.textContent).toBe(
      "dropped",
    );
    expect(onInput).toHaveBeenCalledWith("Drop [dropped](https://example.com/drop-ok)");

    onInput.mockClear();
    rerender(
      <DocumentEditableSurface
        initialHtml="<p>Drop </p>"
        readOnly
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );
    const lockedDrop = createEvent.drop(surface);
    Object.defineProperty(lockedDrop, "dataTransfer", {
      value: makeClipboardData({ "text/html": "<p>Nope</p>" }),
    });
    fireEvent(surface, lockedDrop);
    expect(lockedDrop.defaultPrevented).toBe(true);
    expect(onInput).not.toHaveBeenCalled();
  });

  it("pastes multiline plain text inside a pre/code block without splitting the code fence", () => {
    const contentRef = createRef<HTMLDivElement>();
    const onInput = vi.fn();
    render(
      <DocumentEditableSurface
        initialHtml='<pre><code class="language-ts" data-language="ts">const a = 1;</code></pre>'
        contentRef={contentRef}
        onInput={onInput}
        onSelectionChange={vi.fn()}
      />,
    );

    const surface = screen.getByTestId("document-editor-content");
    const code = surface.querySelector("pre code");
    expect(code).not.toBeNull();
    placeCaretAtEnd(code!);

    const pasteEvent = createEvent.paste(surface);
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: makeClipboardData({ "text/plain": "\nconst b = 2;\n\nconst c = 3;" }),
    });
    fireEvent(surface, pasteEvent);

    expect(surface.querySelectorAll("pre")).toHaveLength(1);
    expect(surface.querySelector("p")).toBeNull();
    expect(onInput).toHaveBeenLastCalledWith(
      "```ts\nconst a = 1;\nconst b = 2;\n\nconst c = 3;\n```",
    );
  });
});

describe("Ticket 02 v24 Slice 4: useNotificationWebhooks localized mutation errors", () => {
  for (const locale of ["zh-CN", "en"] as const) {
    it(`localizes create, update, toggle, delete, and non-Error mutation failures in ${locale}`, async () => {
      setTestLocale(locale);
      const setNotice = vi.fn<(notice: NotificationNotice | null) => void>();
      const setBusy = vi.fn<(busy: string | null) => void>();
      const expectedLoadError =
        locale === "zh-CN"
          ? "无法加载通知设置。"
          : "Unable to load notification settings.";
      const expectedUnreachable =
        locale === "zh-CN"
          ? "无法连接到 Muse 本地控制面。"
          : "Unable to reach Muse Local Control Plane.";
      const expectedFallback =
        locale === "zh-CN" ? "出现了一些问题" : "Something went wrong";

      let mode: "load-err" | "unreachable" = "load-err";
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          const msg =
            mode === "load-err"
              ? "Unable to load notification settings."
              : "Unable to reach Muse Local Control Plane.";
          return makeJsonResponse({ error: { message: msg } }, 500);
        }),
      );

      const { result } = renderHook(
        () =>
          useNotificationWebhooks({
            setBusy,
            setNotice,
            onLogsChanged: vi.fn(),
          }),
        { wrapper: makeLocaleWrapper() },
      );

      // Create error
      act(() => {
        result.current.setName("Alerts");
        result.current.setUrl("https://hooks.example/alerts");
      });
      await act(async () => {
        await result.current.handleSubmitWebhook({
          preventDefault: vi.fn(),
        } as unknown as FormEvent<HTMLFormElement>);
      });
      expect(setNotice).toHaveBeenLastCalledWith({
        kind: "error",
        text: expectedLoadError,
      });

      // Update error
      mode = "unreachable";
      act(() => {
        result.current.beginEditWebhook(SAMPLE_WEBHOOK);
      });
      await act(async () => {
        await result.current.handleSubmitWebhook({
          preventDefault: vi.fn(),
        } as unknown as FormEvent<HTMLFormElement>);
      });
      expect(setNotice).toHaveBeenLastCalledWith({
        kind: "error",
        text: expectedUnreachable,
      });

      // Toggle error
      await act(async () => {
        await result.current.handleToggleWebhook(SAMPLE_WEBHOOK);
      });
      expect(setNotice).toHaveBeenLastCalledWith({
        kind: "error",
        text: expectedUnreachable,
      });

      // Delete error
      await act(async () => {
        await result.current.handleDeleteWebhook(SAMPLE_WEBHOOK);
      });
      expect(setNotice).toHaveBeenLastCalledWith({
        kind: "error",
        text: expectedUnreachable,
      });

      // Non-Error exception
      vi.spyOn(api, "deleteWebhook").mockRejectedValueOnce(
        "unexpected string error",
      );
      await act(async () => {
        await result.current.handleDeleteWebhook(SAMPLE_WEBHOOK);
      });
      expect(setNotice).toHaveBeenLastCalledWith({
        kind: "error",
        text: expectedFallback,
      });

      if (locale === "en") {
        for (const [notice] of setNotice.mock.calls) {
          if (notice) expect(notice.text).not.toMatch(CJK_RE);
        }
      }
    });
  }
});
