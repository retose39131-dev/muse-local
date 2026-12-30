import path from "node:path";
import { DEFAULT_FEED_GUIDANCE } from "@muse/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { feedSettings, goals, routines, runs, threads } from "../src/db/schema.js";
import { FeedService } from "../src/feed/service.js";
import { createTempDir, type TempDir } from "./helpers.js";

describe("Ticket 02 v25 FeedService atomicity and GLOSSARY provenance copy", () => {
  let temp: TempDir;
  let dbHandle: DatabaseHandle | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket02-v25-feed-service");
    dbHandle = openDatabase({ dbPath: path.join(temp.dir, "control-plane.sqlite") });
  });

  afterEach(async () => {
    dbHandle?.close();
    dbHandle = null;
    await temp.cleanup();
  });

  it("upserts singleton feedSettings atomically across initial write, overwrite, and blank fallback", () => {
    if (!dbHandle) throw new Error("Database handle not initialized");
    let nowMs = Date.parse("2026-12-30T08:00:00.000Z");
    const service = new FeedService({
      db: dbHandle.db,
      clock: () => new Date(nowMs),
    });

    const first = service.updateSettings({
      guidance: "  聚焦本地代理与安全边界  ",
    });
    expect(first).toEqual({
      guidance: "聚焦本地代理与安全边界",
      updatedAt: "2026-12-30T08:00:00.000Z",
    });
    expect(dbHandle.db.select().from(feedSettings).all()).toHaveLength(1);

    nowMs = Date.parse("2026-12-30T09:30:00.000Z");
    const second = service.updateSettings({
      guidance: "仅关注开源架构演进",
    });
    expect(second).toEqual({
      guidance: "仅关注开源架构演进",
      updatedAt: "2026-12-30T09:30:00.000Z",
    });
    expect(dbHandle.db.select().from(feedSettings).all()).toHaveLength(1);

    nowMs = Date.parse("2026-12-30T10:00:00.000Z");
    const fallback = service.updateSettings({ guidance: "   " });
    expect(fallback).toEqual({
      guidance: DEFAULT_FEED_GUIDANCE,
      updatedAt: "2026-12-30T10:00:00.000Z",
    });
    const rows = dbHandle.db.select().from(feedSettings).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(1);
  });

  it("uses canonical GLOSSARY term 常规任务 in Routine provenance explanations", () => {
    if (!dbHandle) throw new Error("Database handle not initialized");
    const createdAt = Date.parse("2026-12-30T08:00:00.000Z");

    dbHandle.db
      .insert(threads)
      .values({
        id: "thread_feed_prov",
        kind: "side",
        title: "安全简报讨论",
        createdAt,
        updatedAt: createdAt,
      })
      .run();

    dbHandle.db
      .insert(routines)
      .values({
        id: "routine_morning_radar",
        name: "晨间雷达",
        cronExpression: "0 8 * * *",
        instruction: "汇总今日安全与开源动态",
        threadId: "thread_feed_prov",
        createdAt,
        updatedAt: createdAt,
      })
      .run();

    dbHandle.db
      .insert(goals)
      .values({
        id: "goal_security_watch",
        title: "追踪安全更新",
        routineId: "routine_morning_radar",
        createdAt,
        updatedAt: createdAt,
      })
      .run();

    dbHandle.db
      .insert(runs)
      .values({
        id: "run_morning_radar_1",
        threadId: "thread_feed_prov",
        routineId: "routine_morning_radar",
        title: "执行晨间雷达",
        status: "completed",
        createdAt,
      })
      .run();

    const service = new FeedService({
      db: dbHandle.db,
      clock: () => new Date(createdAt),
    });

    const post = service.create({
      title: "今日安全摘要",
      content: "所有出站代理均保持 no-store。",
      category: "安全",
      threadId: "thread_feed_prov",
      runId: "run_morning_radar_1",
    });

    const provenance = service.provenance(post.id);
    expect(provenance.routineId).toBe("routine_morning_radar");
    expect(provenance.routineName).toBe("晨间雷达");
    expect(provenance.goalId).toBe("goal_security_watch");
    expect(provenance.goalTitle).toBe("追踪安全更新");
    expect(provenance.threadId).toBe("thread_feed_prov");
    expect(provenance.threadTitle).toBe("安全简报讨论");
    expect(provenance.explanation).toContain("由常规任务「晨间雷达」自动生成并发布");
    expect(provenance.explanation).toContain("关联目标「追踪安全更新」");
    expect(provenance.explanation).toContain("分类：安全");
    expect(provenance.explanation).not.toContain("例程");
  });
});
