import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { OwnerSessionDto } from "@muse/shared";
import { setCurrentLocale, translateText } from "../src/lib/i18n";
import {
  BROWSER_PERMISSION_ITEMS,
  BrowserSettingsPanel as ExtractedBrowserSettingsPanel,
} from "../src/components/settings/browser-settings-panel";
import {
  CUSTOM_PROVIDER_PROTOCOL_LABELS,
  customProviderProtocolLabel,
} from "../src/components/settings/custom-provider-form";
import {
  clampUsagePercent,
  deviceLabel,
  DevicesPanel as ExtractedDevicesPanel,
  formatSessionTime,
  formatUsd,
  shortBrowserLabel,
  WalletPanel as ExtractedWalletPanel,
} from "../src/components/settings/devices-wallet-panels";
import {
  buildLegalDocs,
  HelpPanel as ExtractedHelpPanel,
  LegalPanel as ExtractedLegalPanel,
} from "../src/components/settings/help-legal-panels";
import {
  DevicesPanel,
  HelpPanel,
  LegalPanel,
  WalletPanel,
} from "../src/components/settings/info-panels";
import {
  BrowserSettingsPanel,
  NotificationsRoutinesPanel,
  VaultSettingsPanel,
} from "../src/components/settings/settings-panels";
import { VaultSettingsPanel as ExtractedVaultSettingsPanel } from "../src/components/settings/vault-settings-panel";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const en = (text: string, vars?: Record<string, string | number>) =>
  translateText("en", text, vars);
const zh = (text: string, vars?: Record<string, string | number>) =>
  translateText("zh-CN", text, vars);

describe("Ticket 04 v15 custom provider form helpers", () => {
  it("maps custom provider protocols to canonical English labels with OpenAI fallback", () => {
    expect(CUSTOM_PROVIDER_PROTOCOL_LABELS).toEqual({
      "openai-compatible": "OpenAI compatible",
      "anthropic-compatible": "Anthropic compatible",
    });
    expect(customProviderProtocolLabel("openai-compatible")).toBe(
      "OpenAI compatible",
    );
    expect(customProviderProtocolLabel("anthropic-compatible")).toBe(
      "Anthropic compatible",
    );
    expect(customProviderProtocolLabel("unknown-protocol")).toBe(
      "OpenAI compatible",
    );
    expect(customProviderProtocolLabel(null)).toBe("OpenAI compatible");
    expect(customProviderProtocolLabel(undefined)).toBe("OpenAI compatible");
  });
});

describe("Ticket 04 v15 info panel helpers and re-exports", () => {
  it("formats USD amounts, session times, browser/device labels, and clamped usage percentages", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.0042)).toBe("$0.004200");
    expect(formatUsd(-0.0005)).toBe("$-0.000500");
    expect(formatUsd(12.5)).toBe("$12.5000");

    expect(formatSessionTime("not-a-date")).toBe("not-a-date");
    setCurrentLocale("en");
    const formattedIso = formatSessionTime("2026-12-28T10:00:00.000Z");
    expect(formattedIso).not.toBe("2026-12-28T10:00:00.000Z");
    expect(formattedIso.length).toBeGreaterThan(0);

    expect(
      shortBrowserLabel("Mozilla/5.0 (Windows NT 10.0) Edg/130.0 Chrome/130.0"),
    ).toBe("Edge · Windows");
    expect(
      shortBrowserLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X) OPR/114.0"),
    ).toBe("Opera · macOS");
    expect(
      shortBrowserLabel("Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0"),
    ).toBe("Firefox · Linux");
    expect(
      shortBrowserLabel("Mozilla/5.0 (Linux; Android 14) Chrome/131.0"),
    ).toBe("Chrome · Android");
    expect(
      shortBrowserLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/605.1"),
    ).toBe("Safari · iOS");
    expect(shortBrowserLabel("CustomAgent/1.0")).toBe("CustomAgent/1.0");

    const baseSession: OwnerSessionDto = {
      id: "s-1",
      createdAt: "2026-12-28T10:00:00.000Z",
      lastSeenAt: "2026-12-28T11:00:00.000Z",
      expiresAt: "2027-01-28T10:00:00.000Z",
      current: true,
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
    };
    expect(deviceLabel(baseSession, en)).toBe("Chrome · Linux");
    expect(deviceLabel({ ...baseSession, userAgent: "   ", current: true }, en)).toBe(
      "This browser",
    );
    expect(
      deviceLabel({ ...baseSession, userAgent: null, current: false }, en),
    ).toBe("Other signed-in device");

    expect(clampUsagePercent(undefined)).toBe(0);
    expect(clampUsagePercent(-0.25)).toBe(0);
    expect(clampUsagePercent(0.456)).toBe(46);
    expect(clampUsagePercent(1.8)).toBe(100);
  });

  it("builds canonical legal docs and re-exports panel identities unchanged", () => {
    const enDocs = buildLegalDocs(en);
    expect(enDocs.map((doc) => doc.id)).toEqual([
      "muse-privacy",
      "muse-supplement",
      "terms",
      "privacy",
    ]);
    for (const doc of enDocs) {
      expect(doc.label).not.toMatch(CJK_RE);
      for (const paragraph of doc.paragraphs) {
        expect(paragraph).not.toMatch(CJK_RE);
      }
    }

    const zhDocs = buildLegalDocs(zh);
    expect(zhDocs.map((doc) => doc.id)).toEqual([
      "muse-privacy",
      "muse-supplement",
      "terms",
      "privacy",
    ]);
    expect(zhDocs[0]?.label).not.toBe(enDocs[0]?.label);

    expect(DevicesPanel).toBe(ExtractedDevicesPanel);
    expect(WalletPanel).toBe(ExtractedWalletPanel);
    expect(HelpPanel).toBe(ExtractedHelpPanel);
    expect(LegalPanel).toBe(ExtractedLegalPanel);
  });
});

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function resolveRelativeModule(
  fromFile: string,
  specifier: string,
): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

describe("Ticket 04 v15 settings-panels re-exports and acyclic graph", () => {
  it("defines canonical browser permission items and re-exports panel identities unchanged", () => {
    expect(BROWSER_PERMISSION_ITEMS.map((item) => item.id)).toEqual([
      "visit",
      "form",
      "download",
      "upload",
      "credentials",
    ]);
    for (const item of BROWSER_PERMISSION_ITEMS) {
      expect(item.label).not.toMatch(CJK_RE);
      expect(item.description).not.toMatch(CJK_RE);
    }

    expect(BrowserSettingsPanel).toBe(ExtractedBrowserSettingsPanel);
    expect(VaultSettingsPanel).toBe(ExtractedVaultSettingsPanel);
    expect(typeof NotificationsRoutinesPanel).toBe("function");
  });

  it("keeps all settings modules acyclic and free of direct API/fetch calls", () => {
    const settingsDir = path.resolve(
      process.cwd(),
      "src/components/settings",
    );
    const extracted = [
      "custom-provider-form.tsx",
      "custom-provider-list-card.tsx",
      "devices-wallet-panels.tsx",
      "help-legal-panels.tsx",
      "browser-settings-panel.tsx",
      "vault-settings-panel.tsx",
    ];
    for (const filename of extracted) {
      expect(existsSync(path.join(settingsDir, filename)), filename).toBe(true);
    }

    const files = walkTsFiles(settingsDir);
    const settingsSet = new Set(files);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?!type\s+)(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();
    const forbiddenApiRe =
      /(?<![/\w])api\.[a-zA-Z_$]|\bfetch\s*\(|from\s+["'][^"']*\/lib\/api(?:\.js|\.ts)?["']/;
    const isolationViolations: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const deps: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const spec = match[1];
        if (!spec) continue;
        const resolved = resolveRelativeModule(file, spec);
        if (resolved && settingsSet.has(resolved)) {
          deps.push(resolved);
        }
      }
      graph.set(file, deps);

      const lines = source.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? "";
        if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) continue;
        if (forbiddenApiRe.test(line)) {
          isolationViolations.push(
            `${path.relative(settingsDir, file)}:${i + 1}: ${line.trim()}`,
          );
        }
      }
    }

    expect(isolationViolations).toEqual([]);

    const state = new Map<string, "visiting" | "done">();
    const stack: string[] = [];
    const cycles: string[][] = [];

    function visit(node: string) {
      const current = state.get(node);
      if (current === "done") return;
      if (current === "visiting") {
        const start = stack.indexOf(node);
        cycles.push(
          [...stack.slice(start), node].map((entry) =>
            path.relative(settingsDir, entry),
          ),
        );
        return;
      }
      state.set(node, "visiting");
      stack.push(node);
      for (const dep of graph.get(node) ?? []) {
        visit(dep);
      }
      stack.pop();
      state.set(node, "done");
    }

    for (const file of files) visit(file);
    expect(cycles).toEqual([]);
  });
});
