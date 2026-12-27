import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentEditor } from "../src/components/common/document-editor";
import { parseDeepLink } from "../src/lib/deep-link";
import { LocaleProvider } from "../src/lib/i18n";

function renderEditor(initial: string) {
  const onChangeSpy = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <DocumentEditor
        documentKey="notes.md"
        revision={0}
        title="notes.md"
        value={value}
        dirty={false}
        saving={false}
        onChange={(next) => {
          onChangeSpy(next);
          setValue(next);
        }}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
      />
    );
  }
  render(
    <LocaleProvider>
      <Harness />
    </LocaleProvider>,
  );
  return { onChangeSpy };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Ticket 28 DocumentEditor", () => {
  it("parses ?file= deep links into the library view", () => {
    expect(parseDeepLink("/?file=HEARTBEAT.md")).toMatchObject({
      file: "HEARTBEAT.md",
      view: null,
    });
    expect(parseDeepLink("/?view=library").file).toBeNull();
  });

  it("keeps the return button label and title honest", () => {
    renderEditor("# Notes");
    const back = screen.getByTestId("document-back");
    expect(back.getAttribute("aria-label")).toBe("返回系统文件");
    expect(back.getAttribute("title")).toBe("返回系统文件");
    expect(back.getAttribute("title")).not.toContain("并排聊天");
  });

  it("makes source mode editable and two-way synced with the visual editor", () => {
    const { onChangeSpy } = renderEditor("# Draft\n\nHello **world**");
    const visual = screen.getByTestId("document-editor-content");
    visual.innerHTML = "<h2>Visual</h2><p>Body <em>italic</em></p>";
    fireEvent.input(visual);

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const source = screen.getByTestId("document-source");
    expect((source as HTMLTextAreaElement).value).toBe(
      "## Visual\n\nBody *italic*",
    );

    const updated = "# 标题\n\n```ts\nconst value = 1;\n```";
    fireEvent.change(source, { target: { value: updated } });
    expect(onChangeSpy).toHaveBeenLastCalledWith(updated);

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const content = screen.getByTestId("document-editor-content");
    expect(content.querySelector("h1")?.textContent).toBe("标题");
    const code = content.querySelector("pre code");
    expect(code?.textContent).toBe("const value = 1;");
    expect(code?.getAttribute("data-language")).toBe("ts");
  });

  it("saves on Ctrl/Cmd+S inside DocumentEditor and prevents the browser save dialog", () => {
    const onSave = vi.fn();
    render(
      <LocaleProvider>
        <DocumentEditor
          documentKey="notes.md"
          revision={0}
          title="notes.md"
          value="# Notes"
          dirty
          saving={false}
          onChange={() => undefined}
          onSave={onSave}
          onRevert={() => undefined}
          onDownload={() => undefined}
          onDelete={() => undefined}
          onBack={() => undefined}
        />
      </LocaleProvider>,
    );
    const event = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("routes print and PDF export through window.print", () => {
    const printSpy = vi
      .spyOn(window, "print")
      .mockImplementation(() => undefined);
    renderEditor("# Print me");
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-print"));
    expect(printSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-pdf"));
    expect(printSpy).toHaveBeenCalledTimes(2);
  });
});
