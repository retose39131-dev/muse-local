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

describe("SystemFileTable bilingual directory descriptions", () => {
  it("renders localized directory descriptions in zh-CN and zero CJK in en", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    render(
      <LocaleProvider>
        <LocaleSwitchButton target="en" />
        <SystemFileTable
          entries={[WORKSPACE_DIR, CORE_FILE]}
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

    const rowsZh = screen.getAllByTestId("system-file-row");
    expect(rowsZh[0]?.textContent).toContain("文件夹");
    expect(screen.getByTestId("system-file-description").textContent).toBe(
      "沙箱工作区目录",
    );

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    const rowsEn = screen.getAllByTestId("system-file-row");
    expect(rowsEn[0]?.textContent).toContain("Folder");
    expect(screen.getByTestId("system-file-description").textContent).toBe(
      "Sandbox workspace directory",
    );
    expect(screen.getByTestId("system-files-browser").textContent).not.toMatch(
      /[\u4e00-\u9fff]/,
    );
  });

  it("normalizes pre-translated Chinese directory descriptions when switching to en", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const preTranslatedDir: SystemFileEntryDto = {
      ...WORKSPACE_DIR,
      description: "沙箱工作区目录",
    };
    render(
      <LocaleProvider>
        <LocaleSwitchButton target="en" />
        <SystemFileTable
          entries={[preTranslatedDir, CORE_FILE]}
          folderPath="notes"
          loading={false}
          error={null}
          onOpen={vi.fn()}
          onContextMenu={vi.fn()}
          onUp={vi.fn()}
          onRefresh={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("system-file-description").textContent).toBe(
      "沙箱工作区目录",
    );

    fireEvent.click(screen.getByTestId("switch-locale-en"));

    expect(screen.getByTestId("system-file-description").textContent).toBe(
      "Sandbox workspace directory",
    );
    expect(screen.getByTestId("system-files-browser").textContent).not.toMatch(
      /[\u4e00-\u9fff]/,
    );
  });
});
