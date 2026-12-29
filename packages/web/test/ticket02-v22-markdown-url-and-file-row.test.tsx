import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { SystemFileRow } from "../src/components/common/system-file-row";
import { MarkdownContent } from "../src/components/ui/markdown-content";
import {
  sanitizeMarkdownHref,
  sanitizeMarkdownImageSrc,
} from "../src/components/ui/markdown/sanitize-url";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const FILE_ROW_ENTRIES: SystemFileEntryDto[] = [
  {
    name: "notes.md",
    path: "notes.md",
    kind: "file",
    size: 120,
    updatedAt: "2026-12-28T10:00:00.000Z",
    description: null,
    editable: true,
    isCore: false,
  },
  {
    name: "photo.png",
    path: "photo.png",
    kind: "file",
    size: 2048,
    updatedAt: "2026-12-28T10:00:00.000Z",
    description: null,
    editable: false,
    isCore: false,
  },
  {
    name: "spec.pdf",
    path: "spec.pdf",
    kind: "file",
    size: 4096,
    updatedAt: "2026-12-28T10:00:00.000Z",
    description: null,
    editable: false,
    isCore: false,
  },
  {
    name: "bundle.zip",
    path: "bundle.zip",
    kind: "file",
    size: 8192,
    updatedAt: "2026-12-28T10:00:00.000Z",
    description: null,
    editable: false,
    isCore: false,
  },
  {
    name: "workspace",
    path: "workspace",
    kind: "directory",
    size: null,
    updatedAt: null,
    description: "Sandbox workspace directory",
    editable: false,
    isCore: false,
  },
];

function LocaleSwitchButton({ target }: { target: "zh-CN" | "en" }) {
  const { setLocale } = useI18n();
  return (
    <button
      type="button"
      data-testid={`switch-locale-${target}`}
      onClick={() => setLocale(target)}
    >
      {target}
    </button>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("sanitizeMarkdownHref", () => {
  it("accepts and canonicalizes safe http, https, and mailto URLs", () => {
    expect(sanitizeMarkdownHref("https://example.com/docs")).toBe(
      "https://example.com/docs",
    );
    expect(sanitizeMarkdownHref("http://example.com/a?x=1")).toBe(
      "http://example.com/a?x=1",
    );
    expect(sanitizeMarkdownHref("  https://example.com/docs  ")).toBe(
      "https://example.com/docs",
    );
    expect(sanitizeMarkdownHref("mailto:owner@example.com")).toBe(
      "mailto:owner@example.com",
    );
    expect(sanitizeMarkdownHref("mailto:owner@example.com?subject=Hi")).toBe(
      "mailto:owner@example.com?subject=Hi",
    );
  });

  it("rejects unsafe schemes, control characters, protocol-relative, empty mailto, and malformed URLs", () => {
    const rejected = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(2)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "blob:https://example.com/123",
      "//evil.com/path",
      "/local/path",
      "",
      "   ",
      "mailto:",
      "mailto:   ",
      "mailto:?subject=hi",
      "mailto://evil.com",
      "ht\ttp://evil.com",
      "https://evil.com\nfoo",
      "\u0000https://evil.com",
      "https://evil.com\u007f/x",
      "https://",
      "not-a-url",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownHref(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe("sanitizeMarkdownImageSrc", () => {
  it("accepts and canonicalizes http and https image URLs", () => {
    expect(sanitizeMarkdownImageSrc("https://example.com/pic.png")).toBe(
      "https://example.com/pic.png",
    );
    expect(sanitizeMarkdownImageSrc("  http://example.com/pic.jpg  ")).toBe(
      "http://example.com/pic.jpg",
    );
  });

  it("rejects mailto, javascript, data, file, blob, protocol-relative, control chars, and malformed URLs", () => {
    const rejected = [
      "mailto:a@b.com",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "file:///etc/passwd",
      "blob:https://example.com/123",
      "//evil.com/pic.png",
      "ht\ttp://evil.com/pic.png",
      "https://evil.com/pic.png\nfoo",
      "https://",
    ];
    for (const raw of rejected) {
      expect(sanitizeMarkdownImageSrc(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe("MarkdownContent URL and image sanitization", () => {
  it("renders safe https, http, mailto links, autolinks, and bare URLs", () => {
    render(
      <MarkdownContent
        content={[
          "[HTTPS](https://example.com/docs)",
          "[HTTP](http://example.com/a)",
          "[Mail](mailto:owner@example.com)",
          "<mailto:owner@example.com>",
          "https://example.com/bare",
        ].join(" ")}
      />,
    );
    const links = screen.getAllByTestId("markdown-link");
    expect(links.map((node) => node.getAttribute("href"))).toEqual([
      "https://example.com/docs",
      "http://example.com/a",
      "mailto:owner@example.com",
      "mailto:owner@example.com",
      "https://example.com/bare",
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("degrades unsafe links to markdown-unsafe-link with zero anchor tags", () => {
    const { container } = render(
      <MarkdownContent
        content={[
          "[JS](javascript:alert(1))",
          "[Data](data:text/html,<script>alert(1)</script>)",
          "[Tab](ht\ttp://evil.com)",
          "[Newline](https://evil.com\nfoo)",
          "[EmptyMail](mailto:)",
          "[Proto](//evil.com/x)",
        ].join(" ")}
      />,
    );
    const unsafe = screen.getAllByTestId("markdown-unsafe-link");
    expect(unsafe.map((node) => node.textContent)).toEqual([
      "JS",
      "Data",
      "Tab",
      "Newline",
      "EmptyMail",
      "Proto",
    ]);
    expect(container.querySelectorAll("a")).toHaveLength(0);
  });

  it("renders safe https images and degrades unsafe image schemes to markdown-unsafe-image", () => {
    const safeRender = render(
      <MarkdownContent content="![Safe Alt](https://example.com/pic.png)" />,
    );
    const img = screen.getByTestId("markdown-image");
    expect(img.getAttribute("src")).toBe("https://example.com/pic.png");
    expect(img.getAttribute("alt")).toBe("Safe Alt");
    safeRender.unmount();

    const { container } = render(
      <MarkdownContent
        content={[
          "![Mail Pic](mailto:a@b.com)",
          "![JS Pic](javascript:alert(1))",
          "![SVG Pic](data:image/svg+xml,<svg/>)",
          "![Ctrl Pic](ht\ttp://evil.com/a.png)",
        ].join(" ")}
      />,
    );
    const unsafeImages = screen.getAllByTestId("markdown-unsafe-image");
    expect(unsafeImages.map((node) => node.textContent)).toEqual([
      "Mail Pic",
      "JS Pic",
      "SVG Pic",
      "Ctrl Pic",
    ]);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });
});

describe("SystemFileRow bilingual file types and keyboard focus-visible a11y", () => {
  it("renders localized type labels in zh-CN and en with focus-visible classes, aria-hidden icons, and Enter/Space activation", () => {
    const onOpen = vi.fn();
    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <LocaleSwitchButton target="en" />
        <table data-testid="system-file-row-table">
          <tbody>
            {FILE_ROW_ENTRIES.map((entry) => (
              <SystemFileRow
                key={entry.path}
                entry={entry}
                now={new Date("2026-12-28T12:00:00.000Z")}
                onOpen={onOpen}
              />
            ))}
          </tbody>
        </table>
      </LocaleProvider>,
    );

    expect(
      screen.getAllByTestId("system-file-type").map((node) => node.textContent),
    ).toEqual(["文本", "图片", "PDF", "二进制文件", "文件夹"]);

    const rows = screen.getAllByTestId("system-file-row");
    for (const row of rows) {
      expect(row.tabIndex).toBe(0);
      expect(row.className).toContain("focus-visible:outline-none");
      expect(row.className).toContain("focus-visible:ring-2");
      expect(row.className).toContain("focus-visible:ring-inset");
      expect(row.className).toContain("focus-visible:ring-accent");
      const icon = row.querySelector("svg");
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
    }

    fireEvent.keyDown(rows[0]!, { key: "Enter" });
    fireEvent.keyDown(rows[4]!, { key: " " });
    expect(onOpen).toHaveBeenNthCalledWith(1, FILE_ROW_ENTRIES[0]);
    expect(onOpen).toHaveBeenNthCalledWith(2, FILE_ROW_ENTRIES[4]);

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    expect(
      screen.getAllByTestId("system-file-type").map((node) => node.textContent),
    ).toEqual(["Text", "Image", "PDF", "Binary", "Folder"]);
    expect(
      screen.getByTestId("system-file-row-table").textContent,
    ).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
