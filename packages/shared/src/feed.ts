import { z } from "zod";

interface WhatwgUrlLike {
  readonly protocol: string;
  toString(): string;
}

declare const URL: new (input: string) => WhatwgUrlLike;

export const MAX_FEED_POST_TITLE_LENGTH = 200;
export const MAX_FEED_POST_CONTENT_LENGTH = 20_000;
export const MAX_FEED_POST_TAGS = 20;
export const MAX_FEED_GUIDANCE_LENGTH = 4_000;

/** Default Simplified Chinese Feed guidance used before the Owner customizes it. */
export const DEFAULT_FEED_GUIDANCE =
  "根据我的兴趣为我生成动态。语气清晰直接，内容便于快速扫读，尽量避免标题党。";

export const FEED_TOOL_NAMES = {
  publish: "publish_feed_post",
  list: "list_feed_posts",
  delete: "delete_feed_post",
  promptGet: "feed_prompt_get",
  promptUpdate: "feed_prompt_update",
  regenerate: "feed_regenerate",
} as const;

export function normalizeSafeFeedUrl(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function isSafeFeedHttpUrl(raw: string | null | undefined): boolean {
  return normalizeSafeFeedUrl(raw) !== null;
}

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const feedPostUrlSchema = z
  .string()
  .trim()
  .max(2_048, "Feed post URL is too long")
  .refine((value) => value.length === 0 || isSafeFeedHttpUrl(value), {
    message: "Feed post URL must use http:// or https://",
  })
  .transform((value) => normalizeSafeFeedUrl(value))
  .nullable()
  .optional();

export const feedTagsSchema = z
  .union([
    z.array(z.string().trim().min(1).max(60)).max(MAX_FEED_POST_TAGS),
    z
      .string()
      .trim()
      .max(600)
      .transform((value) =>
        value
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0)
          .slice(0, MAX_FEED_POST_TAGS),
      ),
  ])
  .optional();

export const feedPostCreateRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Feed post title is required")
    .max(MAX_FEED_POST_TITLE_LENGTH, "Feed post title is too long"),
  content: z
    .string()
    .trim()
    .max(MAX_FEED_POST_CONTENT_LENGTH, "Feed post content is too long")
    .optional(),
  body: z
    .string()
    .trim()
    .max(MAX_FEED_POST_CONTENT_LENGTH, "Feed post body is too long")
    .optional(),
  text: z
    .string()
    .trim()
    .max(MAX_FEED_POST_CONTENT_LENGTH, "Feed post text is too long")
    .optional(),
  summary: nullableTrimmed(MAX_FEED_POST_CONTENT_LENGTH),
  url: feedPostUrlSchema,
  source: nullableTrimmed(200),
  category: nullableTrimmed(120),
  tags: feedTagsSchema,
  threadId: nullableTrimmed(200),
  runId: nullableTrimmed(200),
});

export type FeedPostCreateRequest = z.infer<typeof feedPostCreateRequestSchema>;

export const feedPostUpdateRequestSchema = z
  .object({
    liked: z.boolean().optional(),
    threadId: nullableTrimmed(200),
  })
  .refine(
    (value) => value.liked !== undefined || value.threadId !== undefined,
    { message: "At least one feed post field must be provided" },
  );

export type FeedPostUpdateRequest = z.infer<typeof feedPostUpdateRequestSchema>;

export const feedPostLikeRequestSchema = z.object({
  liked: z.boolean().optional(),
});

export type FeedPostLikeRequest = z.infer<typeof feedPostLikeRequestSchema>;

export const feedSettingsUpdateRequestSchema = z.object({
  guidance: z
    .string()
    .trim()
    .max(MAX_FEED_GUIDANCE_LENGTH, "Feed guidance is too long"),
});

export type FeedSettingsUpdateRequest = z.infer<
  typeof feedSettingsUpdateRequestSchema
>;

export interface FeedPostDto {
  id: string;
  title: string;
  content: string;
  summary: string | null;
  url: string | null;
  source: string | null;
  category: string | null;
  tags: string[];
  threadId: string | null;
  runId: string | null;
  liked: boolean;
  createdAt: string;
}

export interface FeedPostListResponse {
  posts: FeedPostDto[];
}

export interface FeedPostResponse {
  post: FeedPostDto;
}

export interface FeedSettingsDto {
  guidance: string;
  updatedAt: string | null;
}

export interface FeedSettingsResponse {
  settings: FeedSettingsDto;
}

export interface FeedPostProvenanceDto {
  postId: string;
  title: string;
  source: string | null;
  category: string | null;
  tags: string[];
  threadId: string | null;
  threadTitle: string | null;
  runId: string | null;
  runTitle: string | null;
  runStatus: string | null;
  routineId: string | null;
  routineName: string | null;
  goalId: string | null;
  goalTitle: string | null;
  explanation: string;
  createdAt: string;
}

export const feedRegenerateRequestSchema = z.object({
  count: z.number().int().min(1).max(6).optional(),
  topic: z.string().trim().max(300).optional(),
});

export type FeedRegenerateRequest = z.infer<typeof feedRegenerateRequestSchema>;

export interface FeedRegenerateResponse {
  posts: FeedPostDto[];
  generated: number;
  guidance: string;
}

export interface FeedPostProvenanceResponse {
  provenance: FeedPostProvenanceDto;
}
