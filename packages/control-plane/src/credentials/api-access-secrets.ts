import type { StandInTokenCreatedDto } from "@muse/shared";
import { AppError } from "../errors.js";
import type { StandInTokenService } from "../sentinel/standin-service.js";
import type { Vault } from "../vault/vault.js";
import {
  API_ACCESS_PLACEHOLDER_VAULT_SCOPE,
  type ApiAccessRow,
} from "./api-access-helpers.js";

export interface ApiAccessSecretBindingDeps {
  vault: Pick<Vault, "putSecret" | "getSecret" | "deleteSecret">;
  standInTokens: Pick<StandInTokenService, "create" | "delete" | "get">;
}

export interface BindApiAccessVaultSecretsInput {
  row: Pick<ApiAccessRow, "id" | "serviceName" | "vaultScope" | "vaultName">;
  secret: string;
  allowedHosts: readonly string[];
  allowedMethods: readonly string[] | null;
}

function isStandInTokenNotFound(error: unknown): boolean {
  return error instanceof AppError && error.code === "STANDIN_TOKEN_NOT_FOUND";
}

export function bindApiAccessVaultSecrets(
  deps: ApiAccessSecretBindingDeps,
  input: BindApiAccessVaultSecretsInput,
  onBound: (created: StandInTokenCreatedDto) => void,
): StandInTokenCreatedDto {
  const { row } = input;
  deps.vault.putSecret(row.vaultScope, row.vaultName, input.secret);
  let created: StandInTokenCreatedDto;
  try {
    created = deps.standInTokens.create({
      label: row.serviceName,
      vaultScope: row.vaultScope,
      vaultName: row.vaultName,
      allowedHosts: [...input.allowedHosts],
      ...(input.allowedMethods ? { allowedMethods: [...input.allowedMethods] } : {}),
    });
  } catch (error) {
    deps.vault.deleteSecret(row.vaultScope, row.vaultName);
    throw error;
  }

  try {
    deps.vault.putSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id, created.token);
    onBound(created);
  } catch (error) {
    deps.vault.deleteSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id);
    deps.vault.deleteSecret(row.vaultScope, row.vaultName);
    try {
      deps.standInTokens.delete(created.id);
    } catch {
      // Best-effort rollback cleanup.
    }
    throw error;
  }
  return created;
}

export function cleanupApiAccessRowSecrets(
  deps: ApiAccessSecretBindingDeps,
  row: Pick<ApiAccessRow, "id" | "vaultScope" | "vaultName" | "standInTokenId">,
  deleteStandInToken = true,
): void {
  deps.vault.deleteSecret(row.vaultScope, row.vaultName);
  deps.vault.deleteSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, row.id);
  if (deleteStandInToken && row.standInTokenId) {
    try {
      deps.standInTokens.delete(row.standInTokenId);
    } catch (error) {
      if (!isStandInTokenNotFound(error)) throw error;
    }
  }
}

/** Security boundary: reads ONLY the proxy Stand-in placeholder, never the real Vault secret. */
export function readApiAccessStandInPlaceholder(
  deps: Pick<ApiAccessSecretBindingDeps, "vault">,
  requestId: string,
): string | null {
  return deps.vault.getSecret(API_ACCESS_PLACEHOLDER_VAULT_SCOPE, requestId);
}
