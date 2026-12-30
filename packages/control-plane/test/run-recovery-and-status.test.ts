import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AssistantStatusResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { runs, runSteps, runSubagents, sentinelApprovals, threads } from "../src/db/schema.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

describe("Interrupted zombie Run recovery and accurate Assistant idle status", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("run-recovery-status");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  it("recovers orphaned running Runs and pending approvals on startup so Assistant boots Connected, not Working", async () => {
    const dbPath = path.join(temp.dir, "muse.sqlite3");
    // First boot to apply migrations & ensure main thread, then shut down.
    const initial = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
    });
    initial.close();

    // Simulate an unclean crash leaving behind a running Run, a running step, a pending approval, and a historical budget_exceeded Run.
    const { db: rawDb, close: closeRawDb } = openDatabase({ dbPath });
    const now = Date.now();
    rawDb
      .insert(threads)
      .values({
        id: "main",
        kind: "main",
        title: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    rawDb
      .insert(runs)
      .values([
        {
          id: "zombie-run-1",
          threadId: "main",
          status: "running",
          statusPhrase: "Thinking...",
          title: "Zombie task",
          createdAt: now - 60_000,
          startedAt: now - 59_000,
        },
        {
          id: "zombie-run-waiting",
          threadId: "main",
          status: "waiting_approval",
          statusPhrase: "Waiting for approval...",
          title: "Zombie waiting approval task",
          createdAt: now - 55_000,
          startedAt: now - 54_000,
        },
        {
          id: "budget-run-1",
          threadId: "main",
          status: "budget_exceeded",
          title: "Stopped by budget",
          error: "Daily budget exceeded",
          createdAt: now - 120_000,
          startedAt: now - 119_000,
          completedAt: now - 110_000,
        },
      ])
      .run();
    rawDb
      .insert(runSteps)
      .values([
        {
          runId: "zombie-run-1",
          stepIndex: 0,
          kind: "model",
          status: "running",
          startedAt: now - 59_000,
        },
        {
          runId: "zombie-run-waiting",
          stepIndex: 0,
          kind: "tool",
          toolName: "mcp_siyuan_document",
          status: "waiting_approval",
          startedAt: now - 54_000,
        },
      ])
      .run();
    rawDb
      .insert(runSubagents)
      .values({
        runId: "zombie-run-1",
        subagentIndex: 0,
        label: "Researcher",
        task: "Inspect docs",
        status: "running",
        startedAt: now - 58_000,
      })
      .run();
    rawDb
      .insert(sentinelApprovals)
      .values([
        {
          id: "zombie-approval-1",
          runId: "zombie-run-1",
          threadId: "main",
          toolName: "mcp_siyuan_document",
          actionKind: "connector",
          target: "mcp:srv-1",
          method: "document",
          params: "{}",
          status: "pending",
          createdAt: now - 58_000,
          expiresAt: now + 3_600_000,
        },
        {
          id: "zombie-proxy-approval",
          runId: null,
          threadId: null,
          toolName: "sentinel_http_proxy",
          actionKind: "http",
          target: "api.example.com",
          method: "POST",
          params: "{}",
          status: "pending",
          createdAt: now - 57_000,
          expiresAt: now + 3_600_000,
        },
      ])
      .run();
    closeRawDb();

    // Reboot Control Plane -> orphaned running Run and its pending approval MUST be reconciled.
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setupRes);

    const zombieRun = cp.db
      .select()
      .from(runs)
      .where(eq(runs.id, "zombie-run-1"))
      .get();
    expect(zombieRun?.status).toBe("cancelled");
    expect(zombieRun?.completedAt).not.toBeNull();

    const waitingRun = cp.db
      .select()
      .from(runs)
      .where(eq(runs.id, "zombie-run-waiting"))
      .get();
    expect(waitingRun?.status).toBe("cancelled");

    const waitingStep = cp.db
      .select()
      .from(runSteps)
      .where(eq(runSteps.runId, "zombie-run-waiting"))
      .get();
    expect(waitingStep?.status).toBe("cancelled");

    const orphanedSubagent = cp.db
      .select()
      .from(runSubagents)
      .where(eq(runSubagents.runId, "zombie-run-1"))
      .get();
    expect(orphanedSubagent?.status).toBe("cancelled");

    const zombieApproval = cp.db
      .select()
      .from(sentinelApprovals)
      .where(eq(sentinelApprovals.id, "zombie-approval-1"))
      .get();
    expect(zombieApproval?.status).toBe("cancelled");

    const orphanedProxyApproval = cp.db
      .select()
      .from(sentinelApprovals)
      .where(eq(sentinelApprovals.id, "zombie-proxy-approval"))
      .get();
    expect(orphanedProxyApproval?.status).toBe("cancelled");

    // budget_exceeded stays intact, AND Assistant status reports connected (never stuck on working).
    const statusRes = await fetch(`${server.url}/api/assistant/status`, {
      headers: { cookie },
    });
    expect(statusRes.status).toBe(200);
    const statusBody = await readJson<AssistantStatusResponse>(statusRes);
    expect(statusBody.status).toBe("connected");
    expect(statusBody.activeRunCount).toBe(0);
    expect(statusBody.pendingApprovalCount).toBe(0);
  });

  it("cancels queued Runs in SQLite during graceful Control Plane shutdown", () => {
    const dbPath = path.join(temp.dir, "muse-shutdown.sqlite3");
    const instance = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
    });
    const now = Date.now();
    instance.db
      .insert(runs)
      .values({
        id: "queued-shutdown-run",
        threadId: "main",
        status: "queued",
        title: "Pending queued work",
        createdAt: now,
      })
      .run();
    instance.close();

    const { db: inspectDb, close: closeInspect } = openDatabase({ dbPath });
    const row = inspectDb
      .select()
      .from(runs)
      .where(eq(runs.id, "queued-shutdown-run"))
      .get();
    closeInspect();
    expect(row?.status).toBe("cancelled");
    expect(row?.completedAt).not.toBeNull();
  });
});
