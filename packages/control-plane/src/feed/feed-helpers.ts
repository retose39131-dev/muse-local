import {
  MAX_FEED_POST_TAGS,
  normalizeSafeFeedUrl,
  type FeedPostDto,
  type FeedPostProvenanceDto,
} from "@muse/shared";
import type {
  feedPosts,
  goals,
  routines,
  runs,
  threads,
} from "../db/schema.js";

export type FeedPostRow = typeof feedPosts.$inferSelect;
export type FeedProvenanceRunRow = Pick<
  typeof runs.$inferSelect,
  "id" | "threadId" | "routineId" | "title" | "status"
>;
export type FeedProvenanceRoutineRow = Pick<
  typeof routines.$inferSelect,
  "id" | "name"
>;
export type FeedProvenanceGoalRow = Pick<
  typeof goals.$inferSelect,
  "id" | "title"
>;
export type FeedProvenanceThreadRow = Pick<
  typeof threads.$inferSelect,
  "id" | "title"
>;

export interface BuildFeedProvenanceInput {
  post: FeedPostDto;
  run?: FeedProvenanceRunRow;
  routine?: FeedProvenanceRoutineRow;
  goal?: FeedProvenanceGoalRow;
  thread?: FeedProvenanceThreadRow;
}

export function parseFeedTags(raw: string | null): string[] {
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

export function normalizeFeedTags(
  raw: string[] | string | null | undefined,
): string[] {
  if (!raw) return [];
  const values = Array.isArray(raw) ? raw : raw.split(/[,，]/);
  return values
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0)
    .slice(0, MAX_FEED_POST_TAGS);
}

export function normalizeNullable(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function toFeedPostDto(row: FeedPostRow): FeedPostDto {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    summary: row.summary,
    url: normalizeSafeFeedUrl(row.url),
    source: row.source,
    category: row.category,
    tags: parseFeedTags(row.tags),
    threadId: row.threadId,
    runId: row.runId,
    liked: row.liked,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function buildFeedProvenance(
  input: BuildFeedProvenanceInput,
): FeedPostProvenanceDto {
  const { post, run, routine, goal, thread } = input;
  const routineId = run?.routineId ?? null;
  const threadId = post.threadId ?? run?.threadId ?? null;

  const reasons: string[] = [];
  if (routine?.name) {
    reasons.push(`由常规任务「${routine.name}」自动生成并发布`);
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
