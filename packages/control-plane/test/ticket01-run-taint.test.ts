import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createControlPlane } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { RunTaintService } from "../src/sentinel/taint.js";
import {
  createTempDir,
  TEST_MASTER_KEY,
  type TempDir,
} from "./helpers.js";
import { createFakeClock } from "./sentinel-helpers.js";

describe("Ticket 01 Run taint persistence", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-run-taint");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("keeps in-memory behavior when RunTaintService is constructed without a db", () => {
    const clock = createFakeClock("2026-11-01T10:00:00.000Z");
    const taint = new RunTaintService({ clock: clock.clock });

    expect(taint.isTainted("run-memory")).toBe(false);
    expect(taint.mark("run-memory", "private_memory")).toBe(true);
    expect(taint.mark("run-memory", "private_memory")).toBe(false);
    expect(taint.mark("run-memory", "email_content")).toBe(true);
    expect(taint.isTainted("run-memory")).toBe(true);
    expect(taint.sources("run-memory").sort()).toEqual([
      "email_content",
      "private_memory",
    ]);
    expect(taint.record("run-memory")).toEqual({
      runId: "run-memory",
      sources: expect.arrayContaining(["private_memory", "email_content"]),
      taintedAt: clock.nowMs(),
    });

    taint.clear("run-memory");
    expect(taint.isTainted("run-memory")).toBe(false);
    expect(taint.record("run-memory")).toBeNull();
  });

  it("persists sources, timestamps and clears when a db is injected", () => {
    const dbPath = path.join(temp.dir, "taint.sqlite3");
    const first = openDatabase({ dbPath });
    const firstTaint = new RunTaintService({
      db: first.db,
      clock: () => new Date("2026-11-01T10:00:00.000Z"),
    });
    expect(firstTaint.mark("run-db", "protected_system_file")).toBe(true);
    expect(firstTaint.mark("run-db", "private_memory")).toBe(true);
    first.close();

    const second = openDatabase({ dbPath });
    const secondTaint = new RunTaintService({ db: second.db });
    try {
      expect(secondTaint.isTainted("run-db")).toBe(true);
      expect(secondTaint.sources("run-db").sort()).toEqual([
        "private_memory",
        "protected_system_file",
      ]);
      expect(secondTaint.record("run-db")).toEqual({
        runId: "run-db",
        sources: expect.arrayContaining([
          "protected_system_file",
          "private_memory",
        ]),
        taintedAt: Date.parse("2026-11-01T10:00:00.000Z"),
      });
      secondTaint.clear("run-db");
      expect(secondTaint.isTainted("run-db")).toBe(false);
    } finally {
      second.close();
    }

    const third = openDatabase({ dbPath });
    try {
      const thirdTaint = new RunTaintService({ db: third.db });
      expect(thirdTaint.isTainted("run-db")).toBe(false);
      expect(thirdTaint.sources("run-db")).toEqual([]);
    } finally {
      third.close();
    }
  });

  it("survives a full Control Plane restart and still downgrades tainted egress", async () => {
    let cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
    });
    let taintedAt = 0;
    try {
      expect(cp.sentinel.markRunTainted("run-restart", "private_memory")).toBe(
        true,
      );
      expect(cp.sentinel.markRunTainted("run-restart", "email_content")).toBe(
        true,
      );
      taintedAt = cp.sentinel.taint.record("run-restart")?.taintedAt ?? 0;
      expect(taintedAt).toBeGreaterThan(0);
    } finally {
      cp.close();
    }

    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
    });
    try {
      expect(cp.sentinel.isRunTainted("run-restart")).toBe(true);
      expect(cp.sentinel.taint.sources("run-restart").sort()).toEqual([
        "email_content",
        "private_memory",
      ]);
      expect(cp.sentinel.taint.record("run-restart")?.taintedAt).toBe(taintedAt);
      expect(
        cp.sentinel.evaluate(
          {
            kind: "http",
            target: "example.com",
            method: "GET",
            path: "/export",
            params: {},
            access: "read",
          },
          { runId: "run-restart" },
        ),
      ).toMatchObject({
        effect: "ask",
        reasonCode: "tainted_egress_requires_approval",
        reasonParams: { host: "example.com" },
      });
      cp.sentinel.taint.clear("run-restart");
    } finally {
      cp.close();
    }

    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
    });
    try {
      expect(cp.sentinel.isRunTainted("run-restart")).toBe(false);
      expect(cp.sentinel.taint.sources("run-restart")).toEqual([]);
    } finally {
      cp.close();
    }
  });
});
