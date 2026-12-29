import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { SystemFileRow } from "../src/components/common/system-file-row";
import { MarkdownContent } from "../src/components/ui/markdown-content";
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

describe("MarkdownContent URL and image sanitization (browser)", () => {
  it("renders safe links and images while blocking unsafe schemes and control characters", () => {
    const safeRender = render(
      <MarkdownContent
        content={[
          "[HTTPS](https://example.com/docs)",
          "[HTTP](http://example.com/a)",
          "[Mail](mailto:owner@example.com)",
          "![Safe Alt](https://example.com/pic.png)",
        ].join(" ")}
      />,
    );

    const safeLinks = screen.getAllByTestId("markdown-link");
    expect(safeLinks.map((node) => node.getAttribute("href"))).toEqual([
      "https://example.com/docs",
      "http://example.com/a",
      "mailto:owner@example.com",
    ]);
    for (const link of safeLinks) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }

    const safeImage = screen.getByTestId("markdown-image");
    expect(safeImage.getAttribute("src")).toBe("https://example.com/pic.png");
    expect(safeImage.getAttribute("alt")).toBe("Safe Alt");
    safeRender.unmount();

    const { container } = render(
      <MarkdownContent
        content={[
          "[JS](javascript:alert(1))",
          "[Data](data:text/html,<script>alert(1)</script>)",
          "[Tab](ht\ttp://evil.com)",
          "[Newline](https://evil.com\nfoo)",
          "[EmptyMail](mailto:)",
          "[Proto](//evil.com/x)",
          "![Mail Pic](mailto:a@b.com)",
          "![JS Pic](javascript:alert(1))",
          "![SVG Pic](data:image/svg+xml,<svg/>)",
          "![Ctrl Pic](ht\ttp://evil.com/a.png)",
        ].join(" ")}
      />,
    );

    expect(
      screen.getAllByTestId("markdown-unsafe-link").map((n) => n.textContent),
    ).toEqual(["JS", "Data", "Tab", "Newline", "EmptyMail", "Proto"]);
    expect(
      screen.getAllByTestId("markdown-unsafe-image").map((n) => n.textContent),
    ).toEqual(["Mail Pic", "JS Pic", "SVG Pic", "Ctrl Pic"]);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });
});

describe("SystemFileRow bilingual file types and keyboard focus-visible a11y (browser)", () => {
  it("renders zh-CN and en type labels with focus-visible classes, aria-hidden icons, and keyboard activation", () => {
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

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    expect(
      screen.getAllByTestId("system-file-type").map((node) => node.textContent),
    ).toEqual(["Text", "Image", "PDF", "Binary", "Folder"]);
    expect(
      screen.getByTestId("system-file-row-table").textContent,
    ).not.toMatch(/[\u4e00-\u9fff]/);

    const rows = screen.getAllByTestId("system-file-row");
    for (const row of rows) {
      expect(row.tabIndex).toBe(0);
      expect(row.className).toContain("focus-visible:outline-none");
      expect(row.className).toContain("focus-visible:ring-2");
      expect(row.className).toContain("focus-visible:ring-inset");
      expect(row.className).toContain("focus-visible:ring-accent");
      expect(row.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
        "true",
      );
    }

    rows[0]!.focus();
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0]!, { key: "Enter" });
    rows[4]!.focus();
    expect(document.activeElement).toBe(rows[4]);
    fireEvent.keyDown(rows[4]!, { key: " " });
    expect(onOpen).toHaveBeenNthCalledWith(1, FILE_ROW_ENTRIES[0]);
    expect(onOpen).toHaveBeenNthCalledWith(2, FILE_ROW_ENTRIES[4]);
  });
});
