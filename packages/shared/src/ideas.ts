import { z } from "zod";

export const IDEA_STATUSES = ["active", "dismissed", "started"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

export const IDEA_SOURCES = ["default", "agent"] as const;
export type IdeaSource = (typeof IDEA_SOURCES)[number];

export const ideaStatusFilterSchema = z.enum([...IDEA_STATUSES, "all"]);

export const IDEA_TOOL_NAMES = {
  list: "list_ideas",
  create: "create_idea",
  dismiss: "dismiss_idea",
} as const;

export const MAX_IDEA_TITLE_LENGTH = 200;
export const MAX_IDEA_DESCRIPTION_LENGTH = 2_000;
export const MAX_IDEA_PROMPT_LENGTH = 4_000;
export const MAX_IDEA_CATEGORY_LENGTH = 80;

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const ideaCreateRequestSchema = z.object({
  category: z.string().trim().min(1).max(MAX_IDEA_CATEGORY_LENGTH).optional(),
  title: z
    .string()
    .trim()
    .min(1, "Idea title is required")
    .max(MAX_IDEA_TITLE_LENGTH, "Idea title is too long"),
  description: nullableTrimmed(MAX_IDEA_DESCRIPTION_LENGTH),
  prompt: nullableTrimmed(MAX_IDEA_PROMPT_LENGTH),
  status: z.enum(IDEA_STATUSES).optional(),
  source: z.enum(IDEA_SOURCES).optional(),
});

export type IdeaCreateRequest = z.infer<typeof ideaCreateRequestSchema>;

export const ideaUpdateRequestSchema = z
  .object({
    category: z.string().trim().min(1).max(MAX_IDEA_CATEGORY_LENGTH).optional(),
    title: z
      .string()
      .trim()
      .min(1, "Idea title is required")
      .max(MAX_IDEA_TITLE_LENGTH, "Idea title is too long")
      .optional(),
    description: nullableTrimmed(MAX_IDEA_DESCRIPTION_LENGTH),
    prompt: nullableTrimmed(MAX_IDEA_PROMPT_LENGTH),
    status: z.enum(IDEA_STATUSES).optional(),
  })
  .refine(
    (value) => Object.values(value).some((entry) => entry !== undefined),
    { message: "At least one idea field must be provided" },
  );

export type IdeaUpdateRequest = z.infer<typeof ideaUpdateRequestSchema>;

export const ideaGenerateRequestSchema = z.object({
  count: z.number().int().min(1).max(10).optional(),
  category: z.string().trim().min(1).max(MAX_IDEA_CATEGORY_LENGTH).optional(),
  focus: z.string().trim().max(MAX_IDEA_TITLE_LENGTH).optional(),
});

export type IdeaGenerateRequest = z.infer<typeof ideaGenerateRequestSchema>;

export interface IdeaDto {
  id: string;
  category: string;
  title: string;
  description: string;
  prompt: string;
  status: IdeaStatus;
  source: IdeaSource;
  createdAt: string;
  updatedAt: string;
}

export interface IdeaListResponse {
  ideas: IdeaDto[];
}

export interface IdeaResponse {
  idea: IdeaDto;
}

export interface IdeaGenerateResponse {
  ideas: IdeaDto[];
  generated: number;
}
