import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DATA_RESET_CONFIRMATIONS,
  type DataExportResponse,
  type DataResetResponse,
  type OwnerProfile,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { feedPosts } from "../src/db/schema.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { ScriptedLlmGateway } from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: FakeClock;
  owner: OwnerProfile;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-03-15T07:30:00.000Z");
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: new ScriptedLlmGateway(),
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "MuseTest/1.0",
    },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const ownerRecord = cp.auth.getOwner();
  if (!ownerRecord) {
    throw new Error("Expected Owner record to exist after setup");
  }
  return {
    cp,
    server,
    cookie: sessionCookieFrom(setup),
    clock,
    owner: cp.auth.toProfile(ownerRecord),
  };
}

describe("Ticket 01 v24 Data Controls export Feed URL sanitization", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v24-data-controls");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("sanitizes legacy javascript: and data: Feed URLs to null in buildExport() and GET /api/data/export", async () => {
    harness = await createHarness(temp);
    const createdAt = harness.clock.nowMs();

    harness.cp.db
      .insert(feedPosts)
      .values([
        {
          id: "feed-js",
          title: "Legacy JS link",
          content: "Should strip javascript URL",
          url: "javascript:alert(1)",
          createdAt,
        },
        {
          id: "feed-data",
          title: "Legacy data link",
          content: "Should strip data URL",
          url: "data:text/html,<script>alert(1)</script>",
          createdAt: createdAt + 1,
        },
        {
          id: "feed-https",
          title: "Valid HTTPS link",
          content: "Should preserve safe URL",
          url: "https://example.com/post",
          createdAt: createdAt + 2,
        },
        {
          id: "feed-null",
          title: "Null link",
          content: "Should remain null",
          url: null,
          createdAt: createdAt + 3,
        },
      ])
      .run();

    const exported = await harness.cp.dataControls.buildExport(harness.owner);
    const byId = new Map(exported.feed.map((post) => [post.id, post.url]));
    expect(byId.get("feed-js")).toBeNull();
    expect(byId.get("feed-data")).toBeNull();
    expect(byId.get("feed-https")).toBe("https://example.com/post");
    expect(byId.get("feed-null")).toBeNull();

    const response = await fetch(`${harness.server.url}/api/data/export`, {
      headers: { cookie: harness.cookie },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment");

    const rawText = await response.text();
    expect(rawText).not.toContain("javascript:alert(1)");
    expect(rawText).not.toContain("data:text/html,<script>");

    const payload = JSON.parse(rawText) as DataExportResponse;
    const httpById = new Map(payload.feed.map((post) => [post.id, post.url]));
    expect(httpById.get("feed-js")).toBeNull();
    expect(httpById.get("feed-data")).toBeNull();
    expect(httpById.get("feed-https")).toBe("https://example.com/post");
    expect(httpById.get("feed-null")).toBeNull();
  });
});

describe("Ticket 01 v24 Data Controls post-reset Routine rescheduling", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v24-data-reset");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("invokes routines.rescheduleAll() after deleting routines in dataControls.resetAll()", async () => {
    harness = await createHarness(temp);
    const created = harness.cp.routines.create({
      name: "Morning brief",
      cronExpression: "*/5 * * * *",
      instruction: "Check inbox",
      enabled: true,
    });
    expect(created.enabled).toBe(true);
    expect(created.nextRunAt).not.toBeNull();
    expect(harness.cp.routines.list()).toHaveLength(1);

    const routines = harness.cp.routines;
    const original = routines.rescheduleAll.bind(routines);
    let remainingAtReschedule = -1;
    let returnedAtReschedule = -1;
    const rescheduleSpy = vi
      .spyOn(routines, "rescheduleAll")
      .mockImplementation(() => {
        remainingAtReschedule = routines.list().length;
        const result = original();
        returnedAtReschedule = result.length;
        return result;
      });

    const resetResult = await harness.cp.dataControls.resetAll();
    expect(resetResult.reset).toBe(true);
    expect(rescheduleSpy).toHaveBeenCalledTimes(1);
    expect(remainingAtReschedule).toBe(0);
    expect(returnedAtReschedule).toBe(0);
    expect(routines.list()).toEqual([]);

    harness.clock.advance(10 * 60 * 1000);
    expect(routines.tick()).toEqual([]);
  });

  it("invokes routines.rescheduleAll() after deleting routines on POST /api/data/reset", async () => {
    harness = await createHarness(temp);
    harness.cp.routines.create({
      name: "Evening digest",
      cronExpression: "*/5 * * * *",
      instruction: "Summarize activity",
      enabled: true,
    });
    expect(harness.cp.routines.list()).toHaveLength(1);

    const routines = harness.cp.routines;
    const original = routines.rescheduleAll.bind(routines);
    let remainingAtReschedule = -1;
    const rescheduleSpy = vi
      .spyOn(routines, "rescheduleAll")
      .mockImplementation(() => {
        remainingAtReschedule = routines.list().length;
        return original();
      });

    const response = await fetch(`${harness.server.url}/api/data/reset`, {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ confirmation: DATA_RESET_CONFIRMATIONS[0] }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as DataResetResponse;
    expect(body.reset).toBe(true);
    expect(rescheduleSpy).toHaveBeenCalledTimes(1);
    expect(remainingAtReschedule).toBe(0);
    expect(routines.list()).toEqual([]);
  });
});
