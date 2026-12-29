import { z } from "zod";

const nullableDescription = z.string().trim().max(500).nullable().optional();

export interface PassthroughDomainDto {
  id: string;
  domain: string;
  description: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const passthroughDomainCreateRequestSchema = z.object({
  domain: z.string().trim().min(1, "Domain is required").max(255),
  description: nullableDescription,
  enabled: z.boolean().optional(),
});
export type PassthroughDomainCreateRequest = z.infer<
  typeof passthroughDomainCreateRequestSchema
>;

export const passthroughDomainUpdateRequestSchema = z
  .object({
    domain: z.string().trim().min(1).max(255).optional(),
    description: nullableDescription,
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });
export type PassthroughDomainUpdateRequest = z.infer<
  typeof passthroughDomainUpdateRequestSchema
>;

export interface PassthroughDomainListResponse {
  passthroughDomains: PassthroughDomainDto[];
}

export interface PassthroughDomainResponse {
  passthroughDomain: PassthroughDomainDto;
}

export const standInTokenCreateRequestSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(120),
  allowedHosts: z
    .array(z.string().trim().min(1).max(255))
    .min(1, "At least one allowed host is required"),
  allowedMethods: z
    .array(z.string().trim().min(1).max(16))
    .optional(),
  vaultScope: z.string().trim().min(1, "Vault scope is required").max(120),
  vaultName: z.string().trim().min(1, "Vault secret name is required").max(120),
});
export type StandInTokenCreateRequest = z.infer<
  typeof standInTokenCreateRequestSchema
>;

export interface StandInTokenDto {
  id: string;
  label: string;
  tokenPrefix: string;
  allowedHosts: string[];
  allowedMethods: string[] | null;
  vaultScope: string;
  vaultName: string;
  createdAt: string;
}

export interface StandInTokenCreatedDto extends StandInTokenDto {
  token: string;
}

export interface StandInTokenListResponse {
  standInTokens: StandInTokenDto[];
}

export interface StandInTokenResponse {
  standInToken: StandInTokenCreatedDto;
}
