import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { SystemFileTable } from "../src/components/common/system-file-table";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const CORE_FILE: SystemFileEntryDto = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: 120,
  updatedAt: "2026-12-28T10:00:00.000Z",
  description: "每 30 分钟巡检一次的待办清单；去除注释与标题后为空时静默跳过。",
  editable: true,
  isCore: true,
};

const WORKSPACE_DIR: SystemFileEntryDto = {
  name: "reports",
  path: "reports",
  kind: "directory",
  size: null,
  updatedAt: null,
  description: "Sandbox workspace directory",
  editable: false,
  isCore: false,
};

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

describe("SystemFileTable bilingual directory descriptions (browser)", () => {
  it("renders zh-CN localized description and zero CJK in en across locale toggles", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <LocaleSwitchButton target="en" />
        <SystemFileTable
          entries={[
            WORKSPACE_DIR,
            {
              ...WORKSPACE_DIR,
              name: "cached",
              path: "cached",
              description: "沙箱工作区目录",
            },
            CORE_FILE,
          ]}
          folderPath="."
          loading={false}
          error={null}
          now={new Date("2026-12-28T12:00:00.000Z")}
          onOpen={vi.fn()}
          onContextMenu={vi.fn()}
          onUp={vi.fn()}
          onRefresh={vi.fn()}
        />
      </LocaleProvider>,
    );

    const zhDescriptions = screen
      .getAllByTestId("system-file-description")
      .map((node) => node.textContent);
    expect(zhDescriptions).toEqual(["沙箱工作区目录", "沙箱工作区目录"]);
    expect(screen.getAllByTestId("system-file-row")[0]?.textContent).toContain(
      "文件夹",
    );

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    const enDescriptions = screen
      .getAllByTestId("system-file-description")
      .map((node) => node.textContent);
    expect(enDescriptions).toEqual([
      "Sandbox workspace directory",
      "Sandbox workspace directory",
    ]);
    expect(screen.getAllByTestId("system-file-row")[0]?.textContent).toContain(
      "Folder",
    );
    expect(screen.getByTestId("system-files-browser").textContent).not.toMatch(
      /[\u4e00-\u9fff]/,
    );
  });
});
