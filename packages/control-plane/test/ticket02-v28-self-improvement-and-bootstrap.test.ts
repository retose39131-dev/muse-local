import { Script } from "node:vm";
import {
  DEFAULT_EVENT_HOOK_CRON,
  eventHookCreateRequestSchema,
  eventHookUpdateRequestSchema,
  isSafeEventHookScriptPath,
  isValidEventHookHttpUrl,
} from "@muse/shared";
import { describe, expect, it } from "vitest";
import { SPACE_ACTION_BOOTSTRAP_SCRIPT } from "../src/artifacts/space-action-bootstrap.js";
import { SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT } from "../src/artifacts/space-action-bootstrap-rpc.js";
import { SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT } from "../src/artifacts/space-action-bootstrap-sandbox.js";
import { openDatabase } from "../src/db/client.js";
import { SelfImprovementService } from "../src/self-improvement/service.js";

function createService(
  now: { value: number },
  options: { defaultIntervalMinutes?: number } = {},
) {
  const handle = openDatabase({ dbPath: ":memory:" });
  const service = new SelfImprovementService({
    db: handle.db,
    clock: () => new Date(now.value),
    memory: { list: () => [], delete: () => undefined },
    sweepIntervalMs: 0,
    defaultIntervalMinutes: options.defaultIntervalMinutes,
  });
  return { handle, service };
}

describe("Ticket 02 v28 shared Event Hook schema exports", () => {
  it("keeps event hook constants, validators, and request schemas on @muse/shared", () => {
    expect(DEFAULT_EVENT_HOOK_CRON).toBe("*/30 * * * *");
    expect(isValidEventHookHttpUrl("https://example.com/feed.xml")).toBe(true);
    expect(isValidEventHookHttpUrl("ftp://example.com/feed.xml")).toBe(false);
    expect(isSafeEventHookScriptPath("hooks/scripts/check.mjs")).toBe(true);
    expect(isSafeEventHookScriptPath("../escape.mjs")).toBe(false);

    const created = eventHookCreateRequestSchema.safeParse({
      name: "Release feed",
      kind: "http",
      url: "https://example.com/feed.xml",
    });
    expect(created.success).toBe(true);
    const emptyUpdate = eventHookUpdateRequestSchema.safeParse({});
    expect(emptyUpdate.success).toBe(false);
    const badUpdate = eventHookUpdateRequestSchema.safeParse({
      kind: "http",
      url: "javascript:alert(1)",
    });
    expect(badUpdate.success).toBe(false);
  });
});

describe("Ticket 02 v28 Space action bootstrap script integrity", () => {
  it("composes valid hardened sandbox and RPC sections into the bootstrap script", () => {
    expect(SPACE_ACTION_BOOTSTRAP_SCRIPT).toBe(
      `${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}`,
    );
    expect(() => new Script(SPACE_ACTION_BOOTSTRAP_SCRIPT)).not.toThrow();
    expect(SPACE_ACTION_BOOTSTRAP_SCRIPT.trimStart().startsWith('"use strict";\n(() => {')).toBe(true);
    expect(SPACE_ACTION_BOOTSTRAP_SCRIPT.trimEnd().endsWith("})();")).toBe(true);

    const markers = [
      "objectFreeze",
      "Module.registerHooks",
      "Module._load",
      "NETWORK_DISABLED",
      "BLOCKED_MODULE",
      "BLOCKED_CJS",
      "PROCESS_API_BLOCKED",
      "SPACE_ACTION_RESULT_UNSERIALIZABLE",
      "delete globalThis[globalKey]",
      "objectFreeze(Module)",
      "__muse_rpc",
      "channelToken",
      "sendFrame",
      "callRpc",
      "compileAction",
      "runInit",
      "db.query",
      "state.patch",
      "inference",
    ];
    for (const marker of markers) {
      expect(SPACE_ACTION_BOOTSTRAP_SCRIPT).toContain(marker);
    }
  });
});

describe("Ticket 02 v28 SelfImprovementService settings and schedule seams", () => {
  it("clamps default intervals, recomputes nextRunAt on update, and validates settings patches", () => {
    const now = { value: Date.parse("2026-06-01T10:00:00.000Z") };
    const { handle, service } = createService(now, { defaultIntervalMinutes: 5 });
    try {
      const initial = service.getSettings();
      expect(initial.intervalMinutes).toBe(15);
      expect(initial.nextRunAt).toBe(new Date(now.value + 15 * 60_000).toISOString());

      const updated = service.updateSettings({ intervalMinutes: 60 });
      expect(updated.intervalMinutes).toBe(60);
      expect(updated.nextRunAt).toBe(new Date(now.value + 60 * 60_000).toISOString());

      const disabled = service.updateSettings({ enabled: false });
      expect(disabled.enabled).toBe(false);
      expect(disabled.nextRunAt).toBeNull();

      const reenabled = service.updateSettings({ enabled: true, intervalMinutes: 30 });
      expect(reenabled.enabled).toBe(true);
      expect(reenabled.nextRunAt).toBe(new Date(now.value + 30 * 60_000).toISOString());

      expect(() => service.updateSettings({ intervalMinutes: 1 })).toThrowError(
        expect.objectContaining({ status: 400, code: "VALIDATION_ERROR" }),
      );
    } finally {
      service.close();
      handle.close();
    }
  });

  it("ticks only when due and records a skipped run that advances the next schedule", async () => {
    const now = { value: Date.parse("2026-06-01T10:00:00.000Z") };
    const { handle, service } = createService(now, { defaultIntervalMinutes: 30 });
    try {
      const initial = service.getSettings();
      expect(initial.intervalMinutes).toBe(30);
      expect(await service.tick(new Date(now.value + 29 * 60_000))).toBeNull();

      service.updateSettings({
        memoryConsolidationEnabled: false,
        peopleDossiersEnabled: false,
        feedIdeasCurationEnabled: false,
        skillReviewEnabled: false,
      });
      const due = new Date(now.value + 30 * 60_000);
      const skipped = await service.tick(due);
      expect(skipped).not.toBeNull();
      expect(skipped?.trigger).toBe("scheduled");
      expect(skipped?.status).toBe("skipped");
      expect(skipped?.summary).toContain("no self-improvement tasks are enabled");
      expect(skipped?.details).toEqual({ skippedReason: "no_enabled_tasks" });
      if (!skipped) throw new Error("Expected skipped self-improvement run");
      expect(service.listRuns(10)[0]?.id).toBe(skipped.id);
      expect(service.getRun(skipped.id)).toEqual(skipped);

      const settings = service.getSettings();
      expect(settings.lastRunAt).toBe(due.toISOString());
      expect(settings.nextRunAt).toBe(new Date(due.getTime() + 30 * 60_000).toISOString());
      expect(await service.tick(due)).toBeNull();
    } finally {
      service.close();
      handle.close();
    }
  });
});
