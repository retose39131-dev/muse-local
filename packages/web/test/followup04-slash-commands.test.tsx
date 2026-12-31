import { fireEvent, render, renderHook, screen, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SLASH_COMMANDS,
  matchSlashCommands,
  parseSlashInput,
} from "../src/lib/slash-commands";
import { formatCompactTokens } from "../src/lib/format";
import {
  SlashCommandMenu,
  type SlashCommandMenuEntry,
} from "../src/components/common/slash-command-menu";
import {
  USAGE_DISPLAY_STORAGE_KEY,
  useUsageDisplay,
} from "../src/hooks/use-usage-display";

afterEach(() => {
  window.localStorage.clear();
});

describe("Ticket 04 slash command catalog and parser", () => {
  it("exposes the exact seven Muse commands in order with categories and descriptions", () => {
    expect(SLASH_COMMANDS.map((item) => item.command)).toEqual([
      "/status",
      "/compact",
      "/clear",
      "/usage",
      "/stop",
      "/latest",
      "/activity",
    ]);
    expect(SLASH_COMMANDS.map((item) => item.description)).toEqual([
      "Show current session status",
      "Compact conversation context",
      "Start a fresh context on the next message",
      "Toggle usage display",
      "Stop the current response",
      "Jump back to the latest transcript view",
      "Open the Activity panel",
    ]);
    expect(SLASH_COMMANDS.find((item) => item.name === "activity")?.category).toBe(
      "View",
    );
    expect(
      SLASH_COMMANDS.filter((item) => item.category === "Session"),
    ).toHaveLength(6);
    expect(SLASH_COMMANDS.find((item) => item.name === "usage")?.argsHint).toBe(
      "on | off",
    );
  });

  it("filters by command prefix only while input is a bare slash prefix", () => {
    expect(matchSlashCommands("/").map((item) => item.name)).toHaveLength(7);
    expect(matchSlashCommands("/c").map((item) => item.name)).toEqual([
      "compact",
      "clear",
    ]);
    expect(matchSlashCommands("/co").map((item) => item.name)).toEqual([
      "compact",
    ]);
    expect(matchSlashCommands("/usage ")).toEqual([]);
    expect(matchSlashCommands("/unknown")).toEqual([]);
    expect(matchSlashCommands("hello /status")).toEqual([]);
  });

  it("parses commands, case-insensitive usage arguments and invalid input", () => {
    expect(parseSlashInput("normal message")).toEqual({ type: "message" });
    expect(parseSlashInput("/status")).toEqual({
      type: "command",
      name: "status",
      command: "/status",
    });
    expect(parseSlashInput("/STOP")).toEqual({
      type: "command",
      name: "stop",
      command: "/stop",
    });
    expect(parseSlashInput("/usage ON")).toEqual({
      type: "usage",
      enabled: true,
    });
    expect(parseSlashInput("/usage off")).toEqual({
      type: "usage",
      enabled: false,
    });
    expect(parseSlashInput("/usage")).toEqual({
      type: "invalid-usage",
      raw: "/usage",
    });
    expect(parseSlashInput("/usage maybe")).toEqual({
      type: "invalid-usage",
      raw: "/usage maybe",
    });
    expect(parseSlashInput("/status extra")).toEqual({
      type: "invalid-args",
      command: "/status",
      raw: "/status extra",
    });
    expect(parseSlashInput("/nope")).toEqual({
      type: "unknown",
      name: "nope",
      raw: "/nope",
    });
  });

  it("formats token counts compactly", () => {
    expect(formatCompactTokens(327_900)).toBe("327.9k");
    expect(formatCompactTokens(741)).toBe("741");
    expect(formatCompactTokens(1_500_000)).toBe("1.5m");
    expect(formatCompactTokens(0)).toBe("0");
  });
});

const ENTRIES: SlashCommandMenuEntry[] = [
  {
    name: "status",
    command: "/status",
    description: "查看当前会话状态",
    categoryLabel: "会话",
  },
  {
    name: "usage",
    command: "/usage",
    argsHint: "on | off",
    description: "切换用量显示",
    categoryLabel: "会话",
  },
  {
    name: "activity",
    command: "/activity",
    description: "打开活动面板",
    categoryLabel: "视图",
    categoryTone: "accent",
  },
];

describe("Ticket 04 SlashCommandMenu presentational component", () => {
  it("renders command, description, category badge and active highlight and selects rows", () => {
    const onSelect = vi.fn();
    const onHover = vi.fn();
    render(
      <SlashCommandMenu
        open
        items={ENTRIES}
        activeIndex={1}
        onSelect={onSelect}
        onHover={onHover}
        ariaLabel="斜杠命令"
      />,
    );
    const items = screen.getAllByTestId("slash-command-item");
    expect(items).toHaveLength(3);
    expect(items[1]!.getAttribute("data-active")).toBe("true");
    expect(items[0]!.getAttribute("data-active")).toBe("false");
    expect(items[1]!.textContent).toContain("/usage on | off");
    expect(items[1]!.textContent).toContain("切换用量显示");
    expect(items[1]!.textContent).toContain("会话");
    expect(items[2]!.textContent).toContain("视图");
    fireEvent.mouseEnter(items[2]!);
    expect(onHover).not.toHaveBeenCalled();
    fireEvent.mouseMove(items[2]!, { clientX: 20, clientY: 20 });
    fireEvent.mouseMove(items[2]!, { clientX: 32, clientY: 24 });
    expect(onHover).toHaveBeenCalledWith(2);
    fireEvent.click(items[2]!);
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it("does not render when closed or empty", () => {
    const { rerender } = render(
      <SlashCommandMenu open={false} items={ENTRIES} activeIndex={0} onSelect={() => undefined} />,
    );
    expect(screen.queryByTestId("slash-command-menu")).toBeNull();
    rerender(
      <SlashCommandMenu open items={[]} activeIndex={0} onSelect={() => undefined} />,
    );
    expect(screen.queryByTestId("slash-command-menu")).toBeNull();
  });
});

describe("Ticket 04 usage display preference", () => {
  it("defaults to off and persists on/off in localStorage", () => {
    const { result } = renderHook(() => useUsageDisplay());
    expect(result.current.enabled).toBe(false);
    act(() => result.current.setEnabled(true));
    expect(result.current.enabled).toBe(true);
    expect(window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY)).toBe("on");
    act(() => result.current.setEnabled(false));
    expect(window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY)).toBe("off");

    window.localStorage.setItem(USAGE_DISPLAY_STORAGE_KEY, "on");
    const restored = renderHook(() => useUsageDisplay());
    expect(restored.result.current.enabled).toBe(true);
  });
});
