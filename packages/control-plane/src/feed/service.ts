import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  DEFAULT_FEED_GUIDANCE,
  MAX_FEED_POST_TAGS,
  normalizeSafeFeedUrl,
  type FeedPostDto,
  type FeedPostProvenanceDto,
  type FeedSettingsDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  feedPosts,
  feedSettings,
  goals,
  routines,
  runs,
  threads,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";

type FeedPostRow = typeof feedPosts.$inferSelect;

export interface FeedServiceOptions {
  db: MuseDatabase;
  realtime?: RealtimeHub;
  clock?: () => Date;
}

export interface FeedPostInput {
  title: string;
  content?: string;
  body?: string;
  text?: string;
  summary?: string | null;
  url?: string | null;
  source?: string | null;
  category?: string | null;
  tags?: string[] | string | null;
  threadId?: string | null;
  runId?: string | null;
}

export interface FeedPostUpdate {
  liked?: boolean;
  threadId?: string | null;
}

function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Ignore malformed persisted tags.
  }
  return [];
}

function normalizeTags(raw: FeedPostInput["tags"]): string[] {
  if (!raw) return [];
  const values = Array.isArray(raw) ? raw : raw.split(/[,，]/);
  return values
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)
    .slice(0, MAX_FEED_POST_TAGS);
}

function normalizeNullable(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toDto(row: FeedPostRow): FeedPostDto {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    summary: row.summary,
    url: normalizeSafeFeedUrl(row.url),
    source: row.source,
    category: row.category,
    tags: parseTags(row.tags),
    threadId: row.threadId,
    runId: row.runId,
    liked: row.liked,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export class FeedService {
  private readonly db: MuseDatabase;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;

  constructor(options: FeedServiceOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  list(limit = 100): FeedPostDto[] {
    const bounded = Math.min(Math.max(limit, 1), 200);
    return this.db
      .select()
      .from(feedPosts)
      .orderBy(desc(feedPosts.createdAt), desc(feedPosts.id))
      .limit(bounded)
      .all()
      .map(toDto);
  }

  get(id: string): FeedPostDto {
    const row = this.db
      .select()
      .from(feedPosts)
      .where(eq(feedPosts.id, id))
      .get();
    if (!row) {
      throw new AppError(404, "FEED_POST_NOT_FOUND", "Feed post not found");
    }
    return toDto(row);
  }

  create(input: FeedPostInput): FeedPostDto {
    const title = input.title.trim();
    if (!title) {
      throw new AppError(400, "VALIDATION_ERROR", "Feed post title is required");
    }
    const content =
      (input.content ?? input.body ?? input.text ?? input.summary ?? "").trim() ||
      title;
    const rawUrl = normalizeNullable(input.url);
    const url = rawUrl === null ? null : normalizeSafeFeedUrl(rawUrl);
    if (rawUrl !== null && url === null) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Feed post URL must use http:// or https://",
      );
    }
    const now = this.nowMs();
    const id = `feed_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const row = this.db
      .insert(feedPosts)
      .values({
        id,
        title,
        content,
        summary: normalizeNullable(input.summary),
        url,
        source: normalizeNullable(input.source),
        category: normalizeNullable(input.category),
        tags: JSON.stringify(normalizeTags(input.tags)),
        threadId: normalizeNullable(input.threadId),
        runId: normalizeNullable(input.runId),
        liked: false,
        createdAt: now,
      })
      .returning()
      .get();
    const dto = toDto(row);
    this.realtime?.broadcast({ type: "feed.created", post: dto });
    this.realtime?.broadcast({ type: "feed.updated", post: dto });
    return dto;
  }

  update(id: string, patch: FeedPostUpdate): FeedPostDto {
    this.get(id);
    const values: Partial<FeedPostRow> = {};
    if (patch.liked !== undefined) values.liked = patch.liked;
    if (patch.threadId !== undefined) {
      values.threadId = normalizeNullable(patch.threadId);
    }
    this.db.update(feedPosts).set(values).where(eq(feedPosts.id, id)).run();
    const dto = this.get(id);
    this.realtime?.broadcast({ type: "feed.updated", post: dto });
    return dto;
  }

  setLiked(id: string, liked?: boolean): FeedPostDto {
    const existing = this.get(id);
    return this.update(id, {
      liked: liked === undefined ? !existing.liked : liked,
    });
  }

  delete(id: string): void {
    const existing = this.get(id);
    this.db.delete(feedPosts).where(eq(feedPosts.id, id)).run();
    this.realtime?.broadcast({ type: "feed.deleted", postId: existing.id });
  }

  getSettings(): FeedSettingsDto {
    const row = this.db
      .select()
      .from(feedSettings)
      .where(eq(feedSettings.id, 1))
      .get();
    const guidance = row?.guidance.trim()
      ? row.guidance
      : DEFAULT_FEED_GUIDANCE;
    return {
      guidance,
      updatedAt: row ? new Date(row.updatedAt).toISOString() : null,
    };
  }

  updateSettings(input: { guidance: string }): FeedSettingsDto {
    const guidance = input.guidance.trim() || DEFAULT_FEED_GUIDANCE;
    const now = this.nowMs();
    const existing = this.db
      .select({ id: feedSettings.id })
      .from(feedSettings)
      .where(eq(feedSettings.id, 1))
      .get();
    if (existing) {
      this.db
        .update(feedSettings)
        .set({ guidance, updatedAt: now })
        .where(eq(feedSettings.id, 1))
        .run();
    } else {
      this.db
        .insert(feedSettings)
        .values({ id: 1, guidance, updatedAt: now })
        .run();
    }
    return this.getSettings();
  }

  provenance(id: string): FeedPostProvenanceDto {
    const post = this.get(id);
    const run = post.runId
      ? this.db.select().from(runs).where(eq(runs.id, post.runId)).get()
      : undefined;
    const routineId = run?.routineId ?? null;
    const routine = routineId
      ? this.db.select().from(routines).where(eq(routines.id, routineId)).get()
      : undefined;
    const goal = routineId
      ? this.db
          .select()
          .from(goals)
          .where(eq(goals.routineId, routineId))
          .get()
      : undefined;
    const threadId = post.threadId ?? run?.threadId ?? null;
    const thread = threadId
      ? this.db.select().from(threads).where(eq(threads.id, threadId)).get()
      : undefined;

    const reasons: string[] = [];
    if (routine?.name) {
      reasons.push(`由例程「${routine.name}」自动生成并发布`);
    } else if (run?.title) {
      reasons.push(`由任务「${run.title}」生成并发布`);
    } else if (post.source) {
      reasons.push(`来源：${post.source}`);
    } else {
      reasons.push("由 Muse 依据你的动态版块说明主动整理并发布");
    }
    if (goal?.title) reasons.push(`关联目标「${goal.title}」`);
    if (post.category) reasons.push(`分类：${post.category}`);

    return {
      postId: post.id,
      title: post.title,
      source: post.source,
      category: post.category,
      tags: post.tags,
      threadId,
      threadTitle: thread?.title ?? null,
      runId: post.runId,
      runTitle: run?.title ?? null,
      runStatus: run?.status ?? null,
      routineId,
      routineName: routine?.name ?? null,
      goalId: goal?.id ?? null,
      goalTitle: goal?.title ?? null,
      explanation: `${reasons.join("；")}。`,
      createdAt: new Date(post.createdAt).toISOString(),
    };
  }
}
