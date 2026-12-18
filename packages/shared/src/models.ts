import { z } from "zod";

export const MODEL_PROVIDERS = [
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
] as const;

export type ModelProviderId = (typeof MODEL_PROVIDERS)[number];

export const CUSTOM_PROVIDER_PROTOCOLS = [
  "openai-compatible",
  "anthropic-compatible",
] as const;

export type CustomProviderProtocol = (typeof CUSTOM_PROVIDER_PROTOCOLS)[number];

export type ProviderProtocol = ModelProviderId | CustomProviderProtocol;
export type ProviderKind = "builtin" | "custom";

export const MODEL_ROLES = ["reasoning", "vision", "memory"] as const;

export type ModelRole = (typeof MODEL_ROLES)[number];

export interface ModelCatalogEntry {
  label: string;
  defaultModel: string;
  models: readonly string[];
  supportsEmbedding: boolean;
}

export const MODEL_CATALOG: Record<ModelProviderId, ModelCatalogEntry> = {
  anthropic: {
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-5",
    models: [
      "claude-sonnet-4-5",
      "claude-opus-4-1",
      "claude-haiku-4-5",
    ],
    supportsEmbedding: false,
  },
  openai: {
    label: "OpenAI",
    defaultModel: "gpt-5",
    models: ["gpt-5", "gpt-5-mini", "gpt-4.1", "gpt-4.1-mini"],
    supportsEmbedding: true,
  },
  gemini: {
    label: "Gemini",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    supportsEmbedding: true,
  },
  openrouter: {
    label: "OpenRouter",
    defaultModel: "anthropic/claude-sonnet-4.5",
    models: [
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-5",
      "google/gemini-2.5-pro",
    ],
    supportsEmbedding: true,
  },
};

export const MODEL_ROLE_LABELS: Record<ModelRole, string> = {
  reasoning: "Reasoning",
  vision: "Browser vision",
  memory: "Memory distillation",
};

export const MAX_PROVIDER_KEY_LENGTH = 1_000;
export const MAX_MODEL_ID_LENGTH = 200;
export const MAX_PROVIDER_NAME_LENGTH = 80;
export const MAX_PROVIDER_BASE_URL_LENGTH = 2_048;
export const MAX_PROVIDER_HEADERS = 20;
export const MAX_PROVIDER_HEADER_NAME_LENGTH = 200;
export const MAX_PROVIDER_HEADER_VALUE_LENGTH = 4_000;

export const providerHeaderNameSchema = z
  .string()
  .trim()
  .min(1, "Header name is required")
  .max(MAX_PROVIDER_HEADER_NAME_LENGTH, "Header name is too long")
  .regex(
    /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/,
    "Header name contains invalid characters",
  );

export const providerHeadersSchema = z
  .record(
    z.string(),
    z
      .string()
      .max(MAX_PROVIDER_HEADER_VALUE_LENGTH, "Header value is too long")
      .refine(
        (value) => !/[\r\n]/.test(value),
        "Header value cannot contain line breaks",
      ),
  )
  .refine(
    (headers) => Object.keys(headers).length <= MAX_PROVIDER_HEADERS,
    `At most ${MAX_PROVIDER_HEADERS} custom headers are allowed`,
  )
  .refine(
    (headers) =>
      Object.keys(headers).every((name) => providerHeaderNameSchema.safeParse(name).success),
    "Header name contains invalid characters",
  );

export const providerBaseUrlSchema = z
  .string()
  .trim()
  .min(1, "Base URL is required")
  .max(MAX_PROVIDER_BASE_URL_LENGTH, "Base URL is too long")
  .url("Base URL must be a valid URL")
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "Base URL must be an http(s) URL without embedded credentials",
  )
  .refine((value) => {
    const authority = value.replace(/^https?:\/\//i, "").split(/[/?#]/)[0] ?? "";
    return authority.length > 0 && !authority.includes("@");
  }, "Base URL must be an http(s) URL without embedded credentials");

export const providerKeyRequestSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(1, "API key is required")
    .max(MAX_PROVIDER_KEY_LENGTH, "API key is too long"),
});

export const customProviderCreateRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Provider name is required")
    .max(MAX_PROVIDER_NAME_LENGTH, "Provider name is too long"),
  protocol: z.enum(CUSTOM_PROVIDER_PROTOCOLS),
  baseUrl: providerBaseUrlSchema,
  apiKey: z
    .string()
    .trim()
    .min(1, "API key is required")
    .max(MAX_PROVIDER_KEY_LENGTH, "API key is too long"),
  headers: providerHeadersSchema.optional(),
});

export const customProviderUpdateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Provider name is required")
      .max(MAX_PROVIDER_NAME_LENGTH, "Provider name is too long")
      .optional(),
    protocol: z.enum(CUSTOM_PROVIDER_PROTOCOLS).optional(),
    baseUrl: providerBaseUrlSchema.optional(),
    apiKey: z
      .string()
      .trim()
      .min(1, "API key is required")
      .max(MAX_PROVIDER_KEY_LENGTH, "API key is too long")
      .optional(),
    headers: providerHeadersSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export const providerModelRequestSchema = z.object({
  model: z
    .string()
    .trim()
    .min(1, "Model ID is required")
    .max(MAX_MODEL_ID_LENGTH, "Model ID is too long"),
});

export const modelRouteRequestSchema = z.object({
  provider: z
    .string()
    .trim()
    .min(1, "Provider is required")
    .max(100, "Provider ID is too long"),
  model: z
    .string()
    .trim()
    .min(1, "Model ID is required")
    .max(MAX_MODEL_ID_LENGTH, "Model ID is too long"),
});

export type ProviderKeyRequest = z.infer<typeof providerKeyRequestSchema>;
export type CustomProviderCreateRequest = z.infer<
  typeof customProviderCreateRequestSchema
>;
export type CustomProviderUpdateRequest = z.infer<
  typeof customProviderUpdateRequestSchema
>;
export type ProviderModelRequest = z.infer<typeof providerModelRequestSchema>;
export type ModelRouteRequest = z.infer<typeof modelRouteRequestSchema>;

export interface ProviderStatus {
  id: string;
  kind: ProviderKind;
  label: string;
  protocol: ProviderProtocol;
  baseUrl: string | null;
  configured: boolean;
  keyMasked: string | null;
  headerNames: string[];
  updatedAt: string | null;
  models: string[];
  defaultModel: string;
  supportsEmbedding: boolean;
}

export interface ModelRouteStatus {
  role: ModelRole;
  provider: string | null;
  model: string | null;
  configured: boolean;
}

export interface ModelSettingsResponse {
  providers: ProviderStatus[];
  routes: Record<ModelRole, ModelRouteStatus>;
}

export interface ProviderKeyResponse {
  provider: ProviderStatus;
}

export type ProviderResponse = ProviderKeyResponse;

export interface ModelRouteResponse {
  route: ModelRouteStatus;
}

export interface ProviderTestResponse {
  provider: string;
  ok: boolean;
  latencyMs: number;
  detail: string | null;
}

export interface ProviderModelsFetchResponse {
  provider: string;
  models: string[];
}
