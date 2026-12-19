import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "../../src/lib/i18n";
import { Button } from "../../src/components/ui/button";
import { RichMessageContent } from "../../src/components/rich-cards";

describe("Button contrast in a real browser", () => {
  it("renders white text on blue primary and red danger sm buttons", () => {
    render(
      <LocaleProvider>
        <div>
          <Button variant="primary" size="sm" data-testid="primary-sm">
            保存
          </Button>
          <Button variant="danger" size="sm" data-testid="danger-sm">
            删除
          </Button>
        </div>
      </LocaleProvider>,
    );
    const primary = screen.getByTestId("primary-sm");
    const primaryStyle = getComputedStyle(primary);
    expect(primaryStyle.color).toBe("rgb(255, 255, 255)");
    expect(primaryStyle.backgroundColor).toBe("rgb(0, 90, 191)");

    const danger = screen.getByTestId("danger-sm");
    const dangerStyle = getComputedStyle(danger);
    expect(dangerStyle.color).toBe("rgb(255, 255, 255)");
    expect(dangerStyle.backgroundColor).toBe("rgb(192, 31, 55)");
  });
});

describe("GFM Markdown rendering in chat in a real browser", () => {
  it("renders a real <table> and <strong> for CJK bold and GFM tables", () => {
    render(
      <LocaleProvider>
        <RichMessageContent
          content={[
            "**以后都用中文回复你。** 以及 **Routine (定时任务) **",
            "",
            "| 项目 | 价格 |",
            "| --- | ---: |",
            "| 机票 | ¥3,200 |",
            "| 酒店 | ¥1,800 |",
          ].join("\n")}
        />
      </LocaleProvider>,
    );
    const table = screen.getByTestId("markdown-table");
    expect(table.tagName).toBe("TABLE");
    expect(table.querySelectorAll("thead th").length).toBe(2);
    expect(table.querySelectorAll("tbody tr").length).toBe(2);
    const scroll = screen.getByTestId("markdown-table-scroll");
    expect(getComputedStyle(scroll).overflowX).toBe("auto");

    const strongs = [...document.querySelectorAll("strong")].map(
      (node) => node.textContent,
    );
    expect(strongs).toContain("以后都用中文回复你。");
    expect(strongs).toContain("Routine (定时任务)");
  });

  it("allows copying fenced code blocks with a language badge", async () => {
    const writeText = async () => undefined;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <LocaleProvider>
        <RichMessageContent content={"```ts\nconst answer = 42;\n```"} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("markdown-code-language").textContent).toBe("ts");
    fireEvent.click(screen.getByTestId("markdown-code-copy"));
    expect(await screen.findByText("已复制")).toBeTruthy();
  });
});
