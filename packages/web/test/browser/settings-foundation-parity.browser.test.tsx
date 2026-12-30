import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cog, Pin, Settings } from "lucide-react";
import { LocaleProvider, translateText } from "../../src/lib/i18n";
import { ACCENT_OPTIONS, applyAccent } from "../../src/lib/theme";
import {
  SettingRow,
  SettingsGroup,
  SettingsSelectRow,
  SettingsSubpageHeader,
  SettingsToggleRow,
} from "../../src/components/common/setting-row";
import { SettingsNav } from "../../src/components/common/settings-nav";
import { SettingsModal } from "../../src/components/settings/settings-modal";
import { FloatingMenu } from "../../src/components/ui/floating-menu";
import { ModalDialog } from "../../src/components/ui/modal-dialog";
import { RadioCardGroup } from "../../src/components/ui/radio-card-group";
import { Switch } from "../../src/components/ui/switch";
import { FieldLabel } from "../../src/components/ui/form-field";
import { Tooltip, TooltipProvider } from "../../src/components/ui/tooltip";

const ACCENT_STYLE_VARS = [
  "--accent",
  "--accent-hover",
  "--accent-action",
  "--accent-soft",
  "--ring",
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-action",
  "--color-accent-soft",
  "--color-ring",
] as const;

afterEach(() => {
  for (const name of ACCENT_STYLE_VARS) {
    document.documentElement.style.removeProperty(name);
  }
  delete document.documentElement.dataset.accent;
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
});

describe("Slice 1 — Muse foundation tokens, dark glass, ring binding, and modal squircle", () => {
  it("exposes squircle-32, muse-squircle, missing typography utilities, and elevation-2 y-offset", () => {
    render(
      <LocaleProvider>
        <div>
          <div data-testid="squircle-box" className="squircle-32 size-24" />
          <div data-testid="muse-squircle-box" className="muse-squircle size-24" />
          <p data-testid="type-sub-emph" className="text-subheadline-emphasized">
            Section
          </p>
          <p data-testid="type-sub-lg" className="text-subheadline-large">
            Large
          </p>
          <p data-testid="type-sub-lg-med" className="text-subheadline-large-medium">
            Large medium
          </p>
          <p data-testid="type-body-status" className="text-body-status">
            Status
          </p>
          <p data-testid="type-cap-emph" className="text-caption-1-emphasized">
            Caption
          </p>
          <div data-testid="elev-2" className="shadow-elevation-2 size-12" />
        </div>
      </LocaleProvider>,
    );

    expect(getComputedStyle(screen.getByTestId("squircle-box")).borderRadius).toBe("38px");
    expect(getComputedStyle(screen.getByTestId("muse-squircle-box")).borderRadius).toBe("38px");

    const subEmph = getComputedStyle(screen.getByTestId("type-sub-emph"));
    expect(subEmph.fontSize).toBe("14px");
    expect(subEmph.lineHeight).toBe("20px");
    expect(subEmph.fontWeight).toBe("600");

    const subLg = getComputedStyle(screen.getByTestId("type-sub-lg"));
    expect(subLg.fontSize).toBe("15px");
    expect(subLg.lineHeight).toBe("20px");
    expect(subLg.fontWeight).toBe("400");

    const subLgMed = getComputedStyle(screen.getByTestId("type-sub-lg-med"));
    expect(subLgMed.fontSize).toBe("15px");
    expect(subLgMed.lineHeight).toBe("20px");
    expect(subLgMed.fontWeight).toBe("500");

    const bodyStatus = getComputedStyle(screen.getByTestId("type-body-status"));
    expect(bodyStatus.fontSize).toBe("17px");
    expect(bodyStatus.lineHeight).toBe("22px");
    expect(bodyStatus.fontWeight).toBe("400");

    const capEmph = getComputedStyle(screen.getByTestId("type-cap-emph"));
    expect(capEmph.fontSize).toBe("12px");
    expect(capEmph.lineHeight).toBe("16px");
    expect(capEmph.fontWeight).toBe("600");

    const elev2Shadow = getComputedStyle(screen.getByTestId("elev-2")).boxShadow;
    expect(elev2Shadow).toContain("0px 6px 24px");
  });

  it("adapts muse-glass surfaces in dark mode and binds ring tokens in applyAccent", () => {
    render(
      <LocaleProvider>
        <div>
          <div data-testid="glass" className="muse-glass size-12" />
          <div data-testid="glass-strong" className="muse-glass-strong size-12" />
        </div>
      </LocaleProvider>,
    );

    const lightGlass = getComputedStyle(screen.getByTestId("glass")).backgroundColor;
    const lightGlassStrong = getComputedStyle(
      screen.getByTestId("glass-strong"),
    ).backgroundColor;

    document.documentElement.classList.add("dark");
    const darkGlass = getComputedStyle(screen.getByTestId("glass")).backgroundColor;
    const darkGlassStrong = getComputedStyle(
      screen.getByTestId("glass-strong"),
    ).backgroundColor;

    expect(darkGlass).not.toBe(lightGlass);
    expect(darkGlass).toBe("rgba(28, 28, 30, 0.76)");
    expect(darkGlassStrong).not.toBe(lightGlassStrong);
    expect(darkGlassStrong).not.toContain("255, 255, 255");

    const rose = ACCENT_OPTIONS.find((entry) => entry.id === "rose")!;
    applyAccent("rose");
    expect(document.documentElement.style.getPropertyValue("--ring").trim()).toBe(
      rose.main,
    );
    expect(
      document.documentElement.style.getPropertyValue("--color-ring").trim(),
    ).toBe(rose.main);
  });

  it("gives ModalDialog panels the squircle-32 default corner radius", () => {
    render(
      <LocaleProvider>
        <ModalDialog title="Demo" testId="foundation-modal" onClose={() => undefined}>
          <div>Body</div>
        </ModalDialog>
      </LocaleProvider>,
    );

    const dialog = screen.getByTestId("foundation-modal");
    const panel = dialog.firstElementChild as HTMLElement;
    expect(panel.className).toContain("squircle-32");
    expect(getComputedStyle(panel).borderRadius).toBe("38px");
  });
});

describe("Slice 2 — UI primitives browser parity (Tooltip, FloatingMenu, Switch, RadioCardGroup)", () => {
  it("renders Tooltip trigger directly without an extra span wrapper", async () => {
    render(
      <LocaleProvider>
        <TooltipProvider>
          <div data-testid="tooltip-host">
            <Tooltip content="设置" side="right" testId="tip">
              <button type="button" data-testid="tip-trigger">
                Trigger
              </button>
            </Tooltip>
          </div>
        </TooltipProvider>
      </LocaleProvider>,
    );
    const host = screen.getByTestId("tooltip-host");
    const trigger = screen.getByTestId("tip-trigger");
    expect(trigger.parentElement).toBe(host);
    fireEvent.focus(trigger);
    expect((await screen.findByRole("tooltip")).textContent).toBe("设置");
  });

  it("places FloatingMenu separators between DropdownMenu groups and sizes icons via CSS", async () => {
    render(
      <LocaleProvider>
        <FloatingMenu
          position={{ x: 40, y: 40 }}
          testId="grouped-menu"
          items={[
            { id: "pin", label: "置顶", icon: Pin, testId: "gm-pin" },
            {
              id: "settings",
              label: "设置",
              icon: Settings,
              separatorBefore: true,
              testId: "gm-settings",
            },
          ]}
          onSelect={() => undefined}
          onClose={() => undefined}
        />
      </LocaleProvider>,
    );
    const menu = await screen.findByTestId("grouped-menu");
    const groups = menu.querySelectorAll('[role="group"]');
    expect(groups).toHaveLength(2);
    const separator = menu.querySelector('[role="separator"]');
    expect(separator).toBeTruthy();
    expect(separator?.closest('[role="group"]')).toBeNull();

    const pinButton = screen.getByTestId("gm-pin");
    const icon = pinButton.querySelector("svg")!;
    expect(icon.getAttribute("class") ?? "").not.toContain("size-[15px]");
    expect(Math.round(icon.getBoundingClientRect().width)).toBe(16);
  });

  it("binds FieldLabel htmlFor to Switch id and keeps RadioCardGroup inset divider within bounds", async () => {
    const onCheckedChange = vi.fn();
    render(
      <LocaleProvider>
        <div className="w-[320px]">
          <FieldLabel htmlFor="sync-switch">自动同步</FieldLabel>
          <Switch
            id="sync-switch"
            checked={false}
            onCheckedChange={onCheckedChange}
            testId="sync-switch-control"
          />
          <div data-testid="radio-card-shell" className="w-full rounded-16 bg-fill-secondary-elevated p-1.5">
            <RadioCardGroup
              divided
              ariaLabel="权限"
              value="partial"
              onValueChange={() => undefined}
              options={[
                { value: "partial", title: "部分询问", description: "默认策略" },
                { value: "always", title: "始终询问", description: "每次确认" },
              ]}
            />
          </div>
        </div>
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByText("自动同步"));
    await waitFor(() => expect(onCheckedChange).toHaveBeenCalledWith(true));

    const switchEl = screen.getByTestId("sync-switch-control");
    expect(Math.round(switchEl.getBoundingClientRect().height)).toBe(26);
    expect(Math.round(switchEl.getBoundingClientRect().width)).toBe(44);

    const shell = screen.getByTestId("radio-card-shell");
    const sep = shell.querySelector('[role="separator"]') as HTMLElement;
    expect(sep).toBeTruthy();
    expect(sep.getBoundingClientRect().right).toBeLessThan(
      shell.getBoundingClientRect().right,
    );
    expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth + 1);
  });
});

describe("Slice 3 — Settings shell, nav, row/group primitives, and i18n alignment", () => {
  it("renders SettingsGroup divided inset separators, action, footer, SettingRow disclosures, and composed rows", async () => {
    const onSelectChange = vi.fn();
    const onToggleChange = vi.fn();
    const onBack = vi.fn();

    render(
      <LocaleProvider>
        <div className="w-[527px]">
          <SettingsSubpageHeader
            title="网站凭证"
            backLabel="返回"
            onBack={onBack}
            action={<button type="button">添加</button>}
            testId="subpage-hdr"
            backTestId="subpage-back"
          />
          <SettingsGroup
            label="浏览器权限"
            action={<span data-testid="group-action">操作</span>}
            footer={<span data-testid="group-footer">外置说明文字</span>}
            divided
            testId="settings-group-demo"
          >
            <SettingRow
              label="单行跳转"
              disclosure="chevron"
              onClick={() => undefined}
              testId="row-single"
            />
            <SettingRow
              label="外部文档"
              description="在新标签页打开"
              disclosure="external"
              href="https://example.com"
              external
              testId="row-desc"
            />
            <SettingsSelectRow
              id="visit-perm"
              label="访问网站"
              description="打开并读取页面内容"
              value="ask"
              options={[
                { value: "allow", label: "允许" },
                { value: "ask", label: "请求" },
                { value: "deny", label: "拒绝" },
              ]}
              onValueChange={onSelectChange}
              testId="row-select"
            />
            <SettingsToggleRow
              id="auto-distill"
              label="自动提炼记忆"
              checked={false}
              onCheckedChange={onToggleChange}
              testId="row-toggle"
            />
          </SettingsGroup>
        </div>
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("subpage-back"));
    expect(onBack).toHaveBeenCalledTimes(1);

    const group = screen.getByTestId("settings-group-demo");
    const heading = within(group).getByText("浏览器权限");
    expect(heading.className).toContain("text-subheadline-emphasized");
    expect(within(group).getByTestId("group-action")).toBeTruthy();
    expect(within(group).getByTestId("group-footer")).toBeTruthy();

    const separators = within(group).getAllByRole("separator");
    expect(separators).toHaveLength(3);
    for (const sep of separators) {
      expect(sep.getBoundingClientRect().right).toBeLessThan(
        group.getBoundingClientRect().right,
      );
    }

    expect(
      Math.round(screen.getByTestId("row-single").getBoundingClientRect().height),
    ).toBeGreaterThanOrEqual(56);
    expect(
      Math.round(screen.getByTestId("row-desc").getBoundingClientRect().height),
    ).toBeGreaterThanOrEqual(64);
    expect(screen.getByTestId("row-single").querySelector("svg")).toBeTruthy();
    expect(screen.getByTestId("row-desc").querySelector("svg")).toBeTruthy();

    const selectEl = screen.getByTestId("row-select") as HTMLSelectElement;
    expect(selectEl.tagName).toBe("SELECT");
    fireEvent.change(selectEl, { target: { value: "allow" } });
    expect(onSelectChange).toHaveBeenCalledWith("allow");

    fireEvent.click(screen.getByText("自动提炼记忆"));
    await waitFor(() => expect(onToggleChange).toHaveBeenCalledWith(true));
  });

  it("matches Muse SettingsNav geometry and SettingsModal squircle, paneTitle, H2 header, and i18n tabs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/models") {
          return new Response(JSON.stringify({ providers: [], routes: {} }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/connectors") {
          return new Response(
            JSON.stringify({ connectors: [], permissions: {} }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url === "/api/connectors/mcp") {
          return new Response(JSON.stringify({ servers: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/sentinel/stand-in-tokens") {
          return new Response(JSON.stringify({ tokens: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "/api/credentials") {
          return new Response(JSON.stringify({ credentials: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const onClose = vi.fn();

    const { unmount } = render(
      <LocaleProvider>
        <SettingsNav
          title="设置"
          items={[{ id: "general", label: "通用", icon: Cog }]}
          activeId="general"
          onSelect={() => undefined}
          signOutLabel="退出"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );
    const navBtn = screen.getByTestId("settings-nav-general");
    expect(Math.round(navBtn.getBoundingClientRect().height)).toBe(32);
    expect(navBtn.className).toContain("bg-fill-secondary-elevated");
    expect(navBtn.className).toContain("font-medium");
    expect(screen.getByTestId("settings-sign-out").querySelector("svg")).toBeTruthy();
    unmount();

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={onClose}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="vault"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const dialog = screen.getByTestId("settings-modal");
    const panel = dialog.firstElementChild as HTMLElement;
    expect(getComputedStyle(panel).borderRadius).toBe("38px");
    expect(screen.getByTestId("settings-nav-vault").textContent).toBe("安全存储");
    expect(
      screen.getByRole("heading", { level: 2, name: "安全凭证存储空间" }),
    ).toBeTruthy();
    expect(screen.getByTestId("settings-nav-general").textContent).toBe("通用");
    expect(screen.getByTestId("settings-nav-wallet").textContent).toBe("钱包");
    expect(screen.getByTestId("settings-nav-devices").textContent).toBe("设备");
    expect(screen.getByTestId("settings-nav-permissions").textContent).toBe("权限");
    expect(screen.getByTestId("settings-nav-notifications").textContent).toBe("消息渠道");
    expect(screen.getByTestId("settings-sign-out").textContent).toContain("退出");

    const closeBtn = screen.getByTestId("settings-close");
    expect(getComputedStyle(closeBtn).width).toBe("28px");
    expect(getComputedStyle(closeBtn).height).toBe("28px");
    expect(closeBtn.className).toContain("bg-fill-primary");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it("aligns Settings i18n keys and fixes TW-Chinese leaks without breaking global Allow/Ask/Deny", () => {
    expect(translateText("zh-CN", "General")).toBe("通用");
    expect(translateText("zh-CN", "Wallet")).toBe("钱包");
    expect(translateText("zh-CN", "Devices")).toBe("设备");
    expect(translateText("zh-CN", "Secure Store")).toBe("安全存储");
    expect(translateText("zh-CN", "Secure credential storage")).toBe("安全凭证存储空间");
    expect(translateText("zh-CN", "Connect")).toBe("连接");
    expect(translateText("zh-CN", "Connector presets")).toBe("连接器默认设置");
    expect(translateText("zh-CN", "Network access presets")).toBe("网页访问默认设置");
    expect(
      translateText("zh-CN", "Your data may be shared or the site is unfamiliar."),
    ).toBe("你的信息可能被分享，或你不熟悉该网站时。");
    expect(translateText("zh-CN", "Approval defaults restored.")).toBe(
      "已恢复默认审批设置。",
    );
    expect(translateText("zh-CN", "Report an issue / diagnostics")).toBe(
      "报告问题 / 诊断",
    );
    expect(translateText("zh-CN", "Edit MCP server")).toBe("编辑 MCP 服务");
    expect(
      translateText("zh-CN", 'MCP server "{name}" updated.', { name: "Docs" }),
    ).toBe("MCP 服务“Docs”已更新。");
    expect(translateText("zh-CN", "Owner & security")).toBe("主人与安全");
    expect(
      translateText("zh-CN", "Passkeys, security & personal details"),
    ).toBe("通行密钥、安全与个人详情");
    expect(translateText("zh-CN", "Self-hosted instance")).toBe("本机实例");
    expect(translateText("zh-CN", "Learn more")).toBe("详细了解");
    expect(translateText("zh-CN", "Automatic memory distillation")).toBe("自动提炼记忆");
    expect(translateText("zh-CN", "Read permissions")).toBe("读取权限");
    expect(translateText("zh-CN", "Write & delete permissions")).toBe("写入和删除权限");
    expect(translateText("zh-CN", "Fill saved credentials")).toBe("填写预存凭证");
    expect(translateText("zh-CN", "Sandbox browser")).toBe("沙箱浏览器");
    expect(translateText("zh-CN", "Reset to defaults")).toBe("重置为默认");
    expect(translateText("zh-CN", "External payment methods")).toBe("外部支付方式");
    expect(translateText("zh-CN", "Not required")).toBe("无需配置");
    expect(translateText("zh-CN", "Manage budgets")).toBe("管理预算");
    expect(
      translateText("zh-CN", "# Preference\n- Owner prefers concise Chinese answers."),
    ).toBe("# 偏好\n- 主人偏好简洁的中文回复。");
    expect(translateText("zh-CN", "Model routing")).toBe("模型路由");
    expect(translateText("zh-CN", "Built-in providers")).toBe("内置服务商");
    // Hard invariants preserved:
    expect(translateText("zh-CN", "Sign out")).toBe("退出");
    expect(translateText("zh-CN", "Allow")).toBe("放行");
    expect(translateText("zh-CN", "Ask")).toBe("询问");
    expect(translateText("zh-CN", "Deny")).toBe("拒绝");
    expect(translateText("zh-CN", "Permissions")).toBe("权限");
    expect(translateText("zh-CN", "Channels")).toBe("消息渠道");
    expect(translateText("zh-CN", "Browser allow")).toBe("允许");
    expect(translateText("zh-CN", "Browser ask")).toBe("请求");
    expect(translateText("zh-CN", "Browser deny")).toBe("拒绝");
  });
});
