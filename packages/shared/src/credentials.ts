import { z } from "zod";

export const WEBSITE_CREDENTIAL_URL_MAX = 2_048;
export const WEBSITE_CREDENTIAL_NAME_MAX = 120;
export const WEBSITE_CREDENTIAL_USERNAME_MAX = 500;
export const WEBSITE_CREDENTIAL_PASSWORD_MAX = 2_000;

export const websiteCredentialUrlSchema = z
  .string()
  .trim()
  .min(1, "Website URL is required")
  .max(WEBSITE_CREDENTIAL_URL_MAX, "Website URL is too long")
  .refine(
    (value) => /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(value),
    "Website URL must use http or https",
  );

export const websiteCredentialCreateRequestSchema = z.object({
  url: websiteCredentialUrlSchema,
  name: z
    .string()
    .trim()
    .min(1, "Credential name is required")
    .max(WEBSITE_CREDENTIAL_NAME_MAX),
  username: z
    .string()
    .trim()
    .min(1, "Username is required")
    .max(WEBSITE_CREDENTIAL_USERNAME_MAX),
  password: z
    .string()
    .min(1, "Password is required")
    .max(WEBSITE_CREDENTIAL_PASSWORD_MAX),
});

export type WebsiteCredentialCreateRequest = z.infer<
  typeof websiteCredentialCreateRequestSchema
>;

export const websiteCredentialUpdateRequestSchema = z
  .object({
    url: websiteCredentialUrlSchema.optional(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(WEBSITE_CREDENTIAL_NAME_MAX)
      .optional(),
    username: z
      .string()
      .trim()
      .min(1)
      .max(WEBSITE_CREDENTIAL_USERNAME_MAX)
      .optional(),
    password: z
      .string()
      .min(1)
      .max(WEBSITE_CREDENTIAL_PASSWORD_MAX)
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type WebsiteCredentialUpdateRequest = z.infer<
  typeof websiteCredentialUpdateRequestSchema
>;

export interface WebsiteCredentialDto {
  id: string;
  url: string;
  host: string;
  name: string;
  username: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteCredentialListResponse {
  credentials: WebsiteCredentialDto[];
}

export interface WebsiteCredentialResponse {
  credential: WebsiteCredentialDto;
}

export interface WebsiteCredentialRevealResponse {
  credentialId: string;
  password: string;
}

/** Safe metadata exposed to the model/agent; never includes the password. */
export interface WebsiteCredentialSummary {
  id: string;
  name: string;
  url: string;
  host: string;
  username: string;
}
