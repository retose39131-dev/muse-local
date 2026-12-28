import { z } from "zod";

export const SEARCH_PROVIDERS = [
  "duckduckgo",
  "tavily",
  "brave",
  "searxng",
] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];

const nullableTrimmed = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const nullableApiKey = () =>
  z.string().trim().min(1).max(1_000).nullable().optional();

export const searchSettingsUpdateRequestSchema = z
  .object({
    provider: z.enum(SEARCH_PROVIDERS).optional(),
    searxngUrl: nullableTrimmed(2_048),
    baseUrl: nullableTrimmed(2_048),
    endpoint: nullableTrimmed(2_048),
    apiKey: nullableApiKey(),
    tavilyApiKey: nullableApiKey(),
    braveApiKey: nullableApiKey(),
  })
  .refine(
    (value) =>
      value.provider !== undefined ||
      value.searxngUrl !== undefined ||
      value.baseUrl !== undefined ||
      value.endpoint !== undefined ||
      value.apiKey !== undefined ||
      value.tavilyApiKey !== undefined ||
      value.braveApiKey !== undefined,
    { message: "At least one search setting field must be provided" },
  );

export type SearchSettingsUpdateRequest = z.infer<
  typeof searchSettingsUpdateRequestSchema
>;

export const searchTestRequestSchema = z.object({
  provider: z.enum(SEARCH_PROVIDERS).optional(),
  query: z.string().trim().min(1).max(500).optional(),
});

export type SearchTestRequest = z.infer<typeof searchTestRequestSchema>;

export interface SearchKeyStatus {
  configured: boolean;
  apiKeyMasked: string | null;
}

export interface SearchSettingsResponse {
  provider: SearchProvider;
  searxngUrl: string | null;
  endpoint: string | null;
  configured: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  keys: {
    tavily: SearchKeyStatus;
    brave: SearchKeyStatus;
  };
}

export interface SearchTestResponse {
  provider: SearchProvider;
  ok: boolean;
  latencyMs: number;
  detail: string | null;
  resultCount: number;
}
