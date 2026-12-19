import { afterEach, describe, expect, it, vi } from "vitest";
import { zhTranslations } from "../src/lib/i18n";
import { passkeyOriginIssue } from "../src/lib/passkey";
import { ACCENT_OPTIONS, applyAccent } from "../src/lib/theme";

afterEach(() => {
  for (const name of [
    "--accent",
    "--accent-hover",
    "--accent-action",
    "--accent-soft",
    "--color-accent",
    "--color-accent-hover",
    "--color-accent-action",
    "--color-accent-soft",
  ]) {
    document.documentElement.style.removeProperty(name);
  }
  delete document.documentElement.dataset.accent;
});

describe("Ticket 26 visual baseline and i18n regressions", () => {
  it("exposes eight Muse brand accents and syncs semantic plus legacy tokens", () => {
    expect(ACCENT_OPTIONS).toHaveLength(8);
    expect(new Set(ACCENT_OPTIONS.map((option) => option.id)).size).toBe(8);
    for (const option of ACCENT_OPTIONS) {
      applyAccent(option.id);
      const style = document.documentElement.style;
      expect(style.getPropertyValue("--color-accent")).toBe(option.main);
      expect(style.getPropertyValue("--color-accent-hover")).toBe(option.hover);
      expect(style.getPropertyValue("--color-accent-action")).toBe(option.action);
      expect(style.getPropertyValue("--color-accent-soft")).toBe(option.soft);
      expect(style.getPropertyValue("--accent")).toBe(option.main);
      expect(style.getPropertyValue("--accent-hover")).toBe(option.hover);
      expect(style.getPropertyValue("--accent-action")).toBe(option.action);
      expect(style.getPropertyValue("--accent-soft")).toBe(option.soft);
      expect(document.documentElement.dataset.accent).toBe(option.id);
    }
  });

  it("returns translated i18n keys from passkeyOriginIssue", () => {
    const original = Object.getOwnPropertyDescriptor(
      window,
      "isSecureContext",
    );
    Object.defineProperty(window, "isSecureContext", {
      value: false,
      configurable: true,
    });
    try {
      const key = passkeyOriginIssue();
      expect(key).toBeTruthy();
      expect(key!).not.toMatch(/[\u4e00-\u9fff]/);
      expect(zhTranslations[key!]).toBeTruthy();
      expect(zhTranslations[key!]).not.toBe(key);
    } finally {
      if (original) Object.defineProperty(window, "isSecureContext", original);
      else delete (window as { isSecureContext?: boolean }).isSecureContext;
    }
  });

  it("keeps Chinese terminology mapped to canonical Muse vocabulary", () => {
    expect(zhTranslations["Feed"]).toBe("动态");
    expect(zhTranslations["Ideas"]).toBe("点子");
    expect(zhTranslations["Library"]).toBe("资源库");
    expect(zhTranslations["Main Chat"]).toBe("主聊天");
    expect(zhTranslations["Side Chat"]).toBe("旁聊");
    expect(zhTranslations["Media"]).toBe("影音内容");
    expect(zhTranslations["Podcasts"]).toBe("播客");
    expect(zhTranslations["Relationships"]).toBe("人际关系");
    expect(zhTranslations["Finance"]).toBe("金融");
    expect(zhTranslations["Career"]).toBe("职业");
    expect(zhTranslations["Productivity"]).toBe("效率提升");
    expect(zhTranslations["Tracking"]).toBe("追踪");
    expect(zhTranslations["Ask before some actions"]).toBe("执行某些操作前询问");
    expect(zhTranslations["Always ask"]).toBe("始终询问");
    expect(zhTranslations["Create goal"]).toBe("创建目标");
    expect(zhTranslations["Needs reauthorization"]).toBe("需要重新授权");
    expect(zhTranslations["Master switch"]).toBe("总开关");
  });
});
