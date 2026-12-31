import type { Vault } from "../vault/vault.js";

export const VAULT_EVENT_HOOK_SCOPE = "event_hook";

export function vaultHeadersName(hookId: string): string {
  return `${hookId}:headers`;
}

export function readEventHookVaultHeaders(
  vault: Vault,
  hookId: string,
): Record<string, string> | null {
  const raw = vault.getSecret(
    VAULT_EVENT_HOOK_SCOPE,
    vaultHeadersName(hookId),
  );
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") out[k] = v;
      }
      return Object.keys(out).length > 0 ? out : null;
    }
  } catch {
    // Ignore malformed stored Vault JSON.
  }
  return null;
}

export function writeEventHookVaultHeaders(
  vault: Vault,
  hookId: string,
  headers: Record<string, string> | null,
): string | null {
  if (!headers || Object.keys(headers).length === 0) {
    vault.deleteSecret(VAULT_EVENT_HOOK_SCOPE, vaultHeadersName(hookId));
    return null;
  }
  vault.putSecret(
    VAULT_EVENT_HOOK_SCOPE,
    vaultHeadersName(hookId),
    JSON.stringify(headers),
  );
  return JSON.stringify(Object.keys(headers));
}
