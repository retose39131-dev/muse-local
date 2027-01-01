import type { ReactNode } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibrarySelectionHeader } from "../src/components/library/library-selection-header";
import { LibraryToolbar } from "../src/components/library/library-toolbar";
import {
  SettingsSelectRow,
  SettingsSubpageHeader,
  SettingsToggleRow,
} from "../src/components/common/settings-controls";
import {
  SettingRow,
  SettingsGroup,
} from "../src/components/common/setting-row";
import { LocaleProvider } from "../src/lib/i18n";

function renderLocalized(ui: ReactNode) {
  return render(<LocaleProvider>{ui}</LocaleProvider>);
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("Ticket 02 v30 browser Slice 1: LibraryToolbar sort and view menu", () => {
  it("forwards selection, create, sort, and view-mode menu interactions", async () => {
    const onToggleSelect = vi.fn();
    const onSortModeChange = vi.fn();
    const onViewModeChange = vi.fn();
    const onCreate = vi.fn();
    renderLocalized(
      <LibraryToolbar
        selecting={false}
        onToggleSelect={onToggleSelect}
        sortMode="last-opened"
        onSortModeChange={onSortModeChange}
        viewMode="grid"
        onViewModeChange={onViewModeChange}
        createLabel="Create space"
        onCreate={onCreate}
      />,
    );

    fireEvent.click(screen.getByTestId("library-select-toggle"));
    expect(onToggleSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("library-create-button"));
    expect(onCreate).toHaveBeenCalledTimes(1);

    const sortTrigger = screen.getByTestId("library-sort");
    expect(sortTrigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(sortTrigger);
    const menu = await screen.findByTestId("library-sort-menu");
    expect(sortTrigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      within(menu).getByTestId("library-sort-last-opened").textContent,
    ).toContain("Last opened");
    expect(
      within(menu).getByTestId("library-sort-last-modified").textContent,
    ).toContain("Last modified");
    expect(
      within(menu).getByTestId("library-sort-newest").textContent,
    ).toContain("Date created");
    expect(
      within(menu).getByTestId("library-sort-name-asc").textContent,
    ).toContain("Title");
    expect(
      within(menu).getByTestId("library-view-grid").textContent,
    ).toContain("Grid view");
    expect(
      within(menu).getByTestId("library-view-list").textContent,
    ).toContain("List view");

    fireEvent.click(screen.getByTestId("library-sort-name-asc"));
    expect(onSortModeChange).toHaveBeenCalledWith("name-asc");
    await waitFor(() =>
      expect(screen.queryByTestId("library-sort-menu")).toBeNull(),
    );

    fireEvent.click(sortTrigger);
    await screen.findByTestId("library-sort-menu");
    fireEvent.click(screen.getByTestId("library-view-list"));
    expect(onViewModeChange).toHaveBeenCalledWith("list");
    await waitFor(() =>
      expect(screen.queryByTestId("library-sort-menu")).toBeNull(),
    );
  });

  it("omits grid and list view items when no view-mode callback is provided", async () => {
    renderLocalized(
      <LibraryToolbar
        selecting={false}
        onToggleSelect={() => undefined}
        sortMode="newest"
        onSortModeChange={() => undefined}
        createLabel="Create space"
        onCreate={() => undefined}
      />,
    );

    fireEvent.click(screen.getByTestId("library-sort"));
    const menu = await screen.findByTestId("library-sort-menu");
    expect(within(menu).getByTestId("library-sort-newest")).toBeTruthy();
    expect(screen.queryByTestId("library-view-grid")).toBeNull();
    expect(screen.queryByTestId("library-view-list")).toBeNull();
  });
});

describe("Ticket 02 v30 browser Slice 1: LibrarySelectionHeader controls", () => {
  it("renders selection state, busy spinner, and forwards select, delete, and exit actions", async () => {
    const onSelectAll = vi.fn();
    const onDeselectAll = vi.fn();
    const onDelete = vi.fn();
    const onExit = vi.fn();
    const { rerender } = renderLocalized(
      <LibrarySelectionHeader
        selectedCount={2}
        allSelected={false}
        onSelectAll={onSelectAll}
        onDeselectAll={onDeselectAll}
        onDelete={onDelete}
        onExit={onExit}
      />,
    );

    expect(screen.getByTestId("library-batch-bar-count").textContent).toBe(
      "2 selected",
    );
    const deleteButton = screen.getByTestId("library-batch-bar-delete");
    expect(deleteButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(deleteButton);
    expect(onDelete).toHaveBeenCalledTimes(1);

    const selectAllButton = screen.getByTestId("library-batch-bar-select-all");
    expect(selectAllButton.textContent).toBe("Select all");
    fireEvent.click(selectAllButton);
    expect(onSelectAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("library-batch-bar-close"));
    expect(onExit).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <LibrarySelectionHeader
          selectedCount={2}
          allSelected
          busy
          onSelectAll={onSelectAll}
          onDeselectAll={onDeselectAll}
          onDelete={onDelete}
          onExit={onExit}
        />
      </LocaleProvider>,
    );
    const busyDelete = screen.getByTestId("library-batch-bar-delete");
    expect(busyDelete.hasAttribute("disabled")).toBe(true);
    expect(busyDelete.querySelector(".animate-spin")).not.toBeNull();
    const deselectButton = screen.getByTestId("library-batch-bar-select-all");
    expect(deselectButton.textContent).toBe("Deselect all");
    expect(deselectButton.hasAttribute("disabled")).toBe(true);
    fireEvent.click(deselectButton);
    expect(onDeselectAll).not.toHaveBeenCalled();
    expect(
      screen.getByTestId("library-batch-bar-close").hasAttribute("disabled"),
    ).toBe(true);

    rerender(
      <LocaleProvider>
        <LibrarySelectionHeader
          selectedCount={2}
          allSelected
          onSelectAll={onSelectAll}
          onDeselectAll={onDeselectAll}
          onDelete={onDelete}
          onExit={onExit}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("library-batch-bar-select-all"));
    expect(onDeselectAll).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <LibrarySelectionHeader
          selectedCount={0}
          allSelected={false}
          onSelectAll={onSelectAll}
          onDeselectAll={onDeselectAll}
          onDelete={onDelete}
          onExit={onExit}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("library-batch-bar-delete").hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("Ticket 02 v30 browser Slice 2: settings row and control primitives", () => {
  it("renders settings primitives and forwards subpage, row, select, and toggle interactions", async () => {
    const onBack = vi.fn();
    const onRowClick = vi.fn();
    const onSelectChange = vi.fn();
    const onToggleChange = vi.fn();
    renderLocalized(
      <div className="w-[520px]">
        <SettingsSubpageHeader
          title="Security and Timezone"
          backLabel="Back"
          onBack={onBack}
          action={<span data-testid="subpage-action">Action</span>}
          testId="settings-subpage-header"
          backTestId="settings-subpage-back"
          titleTestId="settings-subpage-title"
        />
        <SettingsGroup
          label="Preferences"
          action={<span data-testid="group-action">Group action</span>}
          footer={<span data-testid="group-footer">Group footer</span>}
          divided
          testId="settings-group"
        >
          <SettingRow
            label="Open timezone"
            description="Drill into timezone settings"
            disclosure="chevron"
            onClick={onRowClick}
            testId="setting-row-click"
          />
          <SettingRow
            label="External docs"
            description="Opens a new tab"
            disclosure="external"
            href="https://example.com/docs"
            external
            testId="setting-row-link"
          />
          <SettingsSelectRow
            id="security-select"
            label="Security level"
            ariaLabel="Security level select"
            description="Choose access policy"
            value="ask"
            options={[
              { value: "allow", label: "Allow" },
              { value: "ask", label: "Ask" },
              { value: "deny", label: "Deny", disabled: true },
            ]}
            onValueChange={onSelectChange}
            testId="setting-select-control"
            rowTestId="setting-select-row"
          />
          <SettingsToggleRow
            id="timezone-toggle"
            label="Auto detect timezone"
            description="Use system timezone"
            checked={false}
            onCheckedChange={onToggleChange}
            testId="setting-toggle-control"
            rowTestId="setting-toggle-row"
          />
        </SettingsGroup>
      </div>,
    );

    expect(screen.getByTestId("settings-subpage-title").textContent).toBe(
      "Security and Timezone",
    );
    expect(screen.getByTestId("subpage-action").textContent).toBe("Action");
    const backButton = screen.getByTestId("settings-subpage-back");
    expect(backButton.getAttribute("aria-label")).toBe("Back");
    fireEvent.click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);

    const group = screen.getByTestId("settings-group");
    expect(within(group).getByText("Preferences")).toBeTruthy();
    expect(within(group).getByTestId("group-action")).toBeTruthy();
    expect(within(group).getByTestId("group-footer")).toBeTruthy();
    expect(within(group).getAllByRole("separator")).toHaveLength(3);

    fireEvent.click(screen.getByTestId("setting-row-click"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    const linkRow = screen.getByTestId("setting-row-link");
    expect(linkRow.tagName).toBe("A");
    expect(linkRow.getAttribute("href")).toBe("https://example.com/docs");
    expect(linkRow.getAttribute("target")).toBe("_blank");
    expect(linkRow.getAttribute("rel")).toBe("noreferrer noopener");
    expect(linkRow.querySelectorAll("svg")).toHaveLength(1);

    const select = screen.getByTestId("setting-select-control");
    expect(select.tagName).toBe("SELECT");
    expect(select.getAttribute("aria-label")).toBe("Security level select");
    expect(select.getAttribute("id")).toBe("security-select");
    expect(screen.getByTestId("setting-select-row").tagName).toBe("DIV");
    expect(screen.getByText("Security level").getAttribute("for")).toBe(
      "security-select",
    );
    fireEvent.change(select, { target: { value: "allow" } });
    expect(onSelectChange).toHaveBeenCalledWith("allow");
    const denyOption = select.querySelector('option[value="deny"]');
    expect(denyOption).not.toBeNull();
    expect(denyOption?.hasAttribute("disabled")).toBe(true);

    const toggle = screen.getByTestId("setting-toggle-control");
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.getAttribute("id")).toBe("timezone-toggle");
    expect(screen.getByTestId("setting-toggle-row").tagName).toBe("DIV");
    fireEvent.click(screen.getByText("Auto detect timezone"));
    await waitFor(() => expect(onToggleChange).toHaveBeenCalledWith(true));
  });
});
