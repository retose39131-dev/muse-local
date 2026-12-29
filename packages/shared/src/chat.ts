import { z } from "zod";

export * from "./chat-dto.js";

export const MAIN_THREAD_ID = "main";
export const MAX_MESSAGE_LENGTH = 50_000;
export const MAX_THREAD_TITLE_LENGTH = 120;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_NAME_LENGTH = 255;
export const MAX_ATTACHMENTS_PER_MESSAGE = 20;
export const DEFAULT_SIDE_THREAD_TITLE = "New side chat";

export const presentedOptionSchema = z.object({
  label: z.string().trim().min(1).max(160),
  sendText: z.string().trim().min(1).max(2_000),
  subtitle: z.string().trim().min(1).max(240).optional(),
});

export type PresentedOption = z.infer<typeof presentedOptionSchema>;

export const presentOptionsParamsSchema = z.object({
  options: z.array(presentedOptionSchema).min(1).max(12),
});

export type PresentOptionsParams = z.infer<typeof presentOptionsParamsSchema>;

export const sendMessageRequestSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(MAX_MESSAGE_LENGTH, "Message is too long"),
  attachmentIds: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_ATTACHMENTS_PER_MESSAGE)
    .optional(),
  replyToMessageId: z.number().int().positive().nullable().optional(),
});

export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;

export const threadCreateRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Thread title cannot be empty")
    .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
    .optional(),
});

export type ThreadCreateRequest = z.infer<typeof threadCreateRequestSchema>;

export const threadUpdateRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Thread title cannot be empty")
      .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
      .optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.pinned !== undefined ||
      value.archived !== undefined,
    { message: "At least one field must be provided" },
  );

export type ThreadUpdateRequest = z.infer<typeof threadUpdateRequestSchema>;

export const threadArchiveFilterSchema = z
  .enum(["active", "archived", "all"])
  .default("active");

export type ThreadArchiveFilter = z.infer<typeof threadArchiveFilterSchema>;

export const messageOptionSelectionRequestSchema = z.object({
  option: z.string().trim().min(1).max(2_000),
});

export type MessageOptionSelectionRequest = z.infer<
  typeof messageOptionSelectionRequestSchema
>;

export const messageReactionRequestSchema = z.object({
  emoji: z.string().trim().min(1).max(32),
});

export type MessageReactionRequest = z.infer<
  typeof messageReactionRequestSchema
>;

export const THREAD_SESSION_COMMANDS = [
  "/status",
  "/compact",
  "/clear",
] as const;

export type ThreadSessionCommand = (typeof THREAD_SESSION_COMMANDS)[number];

export const threadCommandRequestSchema = z.object({
  command: z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const trimmed = value.trim();
      if (!trimmed) return trimmed;
      return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    },
    z.enum(THREAD_SESSION_COMMANDS),
  ),
  usageDisplay: z.boolean().optional(),
});

export type ThreadCommandRequest = z.infer<typeof threadCommandRequestSchema>;
