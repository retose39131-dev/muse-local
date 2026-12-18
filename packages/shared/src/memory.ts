import { z } from "zod";

export const MEMORY_CATEGORIES = [
  "preference",
  "fact",
  "contact",
  "goal",
  "rule",
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: "Preference",
  fact: "Fact",
  contact: "Contact",
  goal: "Goal",
  rule: "Rule",
};

export const MEMORY_MAX_CONTENT_LENGTH = 4_000;
export const MEMORY_SOURCE_MAX_LENGTH = 200;

const contentSchema = z
  .string()
  .trim()
  .min(1, "Memory content cannot be empty")
  .max(MEMORY_MAX_CONTENT_LENGTH, "Memory content is too long");

const categorySchema = z.enum(MEMORY_CATEGORIES);
const sourceThreadSchema = z
  .string()
  .trim()
  .min(1)
  .max(MEMORY_SOURCE_MAX_LENGTH)
  .nullable();

export const memoryCreateRequestSchema = z.object({
  content: contentSchema,
  category: categorySchema.optional(),
  pinned: z.boolean().optional(),
  sourceThreadId: sourceThreadSchema.optional(),
  sourceRunId: z
    .string()
    .trim()
    .min(1)
    .max(MEMORY_SOURCE_MAX_LENGTH)
    .nullable()
    .optional(),
});

export type MemoryCreateRequest = z.infer<typeof memoryCreateRequestSchema>;

export const memoryUpdateRequestSchema = z
  .object({
    content: contentSchema.optional(),
    category: categorySchema.optional(),
    pinned: z.boolean().optional(),
    sourceThreadId: sourceThreadSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type MemoryUpdateRequest = z.infer<typeof memoryUpdateRequestSchema>;

export const memoryImportRequestSchema = z.object({
  markdown: z.string().min(1, "Markdown content is required").max(1_000_000),
  replace: z.boolean().optional(),
});

export type MemoryImportRequest = z.infer<typeof memoryImportRequestSchema>;

export const memorySettingsUpdateRequestSchema = z
  .object({
    autoExtract: z.boolean().optional(),
    embeddingProvider: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .nullable()
      .optional(),
    embeddingModel: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .nullable()
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type MemorySettingsUpdateRequest = z.infer<
  typeof memorySettingsUpdateRequestSchema
>;

export const EMBEDDING_MODEL_DEFAULTS: Record<string, string> = {
  anthropic: "",
  openai: "text-embedding-3-small",
  gemini: "gemini-embedding-001",
  openrouter: "openai/text-embedding-3-small",
};

export interface MemoryDto {
  id: number;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  sourceThreadId: string | null;
  sourceRunId: string | null;
  hasEmbedding: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryListResponse {
  memories: MemoryDto[];
}

export interface MemoryResponse {
  memory: MemoryDto;
}

export interface MemoryImportResponse {
  imported: number;
  skipped: number;
  total: number;
}

export interface MemoryEmbeddingStatus {
  provider: string | null;
  model: string | null;
  configured: boolean;
}

export interface MemorySettingsResponse {
  autoExtract: boolean;
  embedding: MemoryEmbeddingStatus;
}
