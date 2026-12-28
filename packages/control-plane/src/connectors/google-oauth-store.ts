import { randomBytes } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { GOOGLE_WORKSPACE_CONNECTOR_ID } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { connectorConnections, connectorOAuthStates } from "../db/schema.js";
import type { Vault } from "../vault/vault.js";

const PROVIDER = GOOGLE_WORKSPACE_CONNECTOR_ID;
const VAULT_SCOPE = "connector_google";
const SECRET_CLIENT_ID = "client_id";
const SECRET_CLIENT_SECRET = "client_secret";
const SECRET_REFRESH_TOKEN = "refresh_token";
const SECRET_ACCESS_TOKEN = "access_token";

export type ConnectionRow = typeof connectorConnections.$inferSelect;
export type OAuthStateRow = typeof connectorOAuthStates.$inferSelect;

export interface GoogleOAuthStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
}

export interface SaveGoogleCredentialsInput {
  clientId: string;
  clientSecret: string;
  redirectUri: string | null;
}

export interface PersistConnectedSessionInput {
  redirectUri: string;
  clientId: string;
  accessToken: string;
  refreshToken?: string;
  accountEmail: string | null;
  scopes: string[];
  expiresInSeconds: number | undefined;
  connectedAt: number;
}

export interface PersistRefreshedTokenInput {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number | undefined;
  refreshedAt: number;
}

function normalizeExpiresInSeconds(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 3_600;
}

/**
 * Persistence seam for Google Workspace OAuth: Vault credentials/tokens,
 * connector connection rows and one-time OAuth authorization states.
 */
export class GoogleOAuthStore {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(options: GoogleOAuthStoreOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getConnectionRow(): ConnectionRow | undefined {
    return this.db
      .select()
      .from(connectorConnections)
      .where(eq(connectorConnections.provider, PROVIDER))
      .get();
  }

  getCredentials(): { clientId: string; clientSecret: string } | null {
    const clientId = this.vault.getSecret(VAULT_SCOPE, SECRET_CLIENT_ID);
    const clientSecret = this.vault.getSecret(VAULT_SCOPE, SECRET_CLIENT_SECRET);
    if (!clientId || !clientSecret) return null;
    return { clientId, clientSecret };
  }

  getAccessToken(): string | null {
    return this.vault.getSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN);
  }

  getRefreshToken(): string | null {
    return this.vault.getSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN);
  }

  private upsertConnection(
    values: Omit<ConnectionRow, "provider" | "createdAt" | "updatedAt"> & {
      createdAt?: number;
    },
  ): void {
    const existing = this.getConnectionRow();
    const now = this.nowMs();
    if (existing) {
      this.db
        .update(connectorConnections)
        .set({ ...values, updatedAt: now })
        .where(eq(connectorConnections.provider, PROVIDER))
        .run();
      return;
    }
    this.db
      .insert(connectorConnections)
      .values({
        provider: PROVIDER,
        ...values,
        createdAt: values.createdAt ?? now,
        updatedAt: now,
      })
      .run();
  }

  saveCredentials(input: SaveGoogleCredentialsInput): void {
    const existing = this.getConnectionRow();
    this.vault.putSecret(VAULT_SCOPE, SECRET_CLIENT_ID, input.clientId);
    this.vault.putSecret(VAULT_SCOPE, SECRET_CLIENT_SECRET, input.clientSecret);
    this.upsertConnection({
      status: existing?.status ?? "disconnected",
      redirectUri: input.redirectUri,
      clientIdLast4: input.clientId.slice(-4),
      accountEmail: existing?.accountEmail ?? null,
      scopes: existing?.scopes ?? null,
      accessTokenExpiresAt: existing?.accessTokenExpiresAt ?? null,
      connectedAt: existing?.connectedAt ?? null,
      lastRefreshAt: existing?.lastRefreshAt ?? null,
      lastError: existing?.lastError ?? null,
    });
  }

  createOAuthState(input: { redirectUri: string; ttlMs: number }): string {
    const now = this.nowMs();
    this.db
      .delete(connectorOAuthStates)
      .where(lte(connectorOAuthStates.expiresAt, now))
      .run();
    const state = randomBytes(24).toString("hex");
    this.db
      .insert(connectorOAuthStates)
      .values({
        state,
        provider: PROVIDER,
        redirectUri: input.redirectUri,
        createdAt: now,
        expiresAt: now + input.ttlMs,
      })
      .run();
    return state;
  }

  consumeOAuthState(state: string): OAuthStateRow | undefined {
    const row = this.db
      .select()
      .from(connectorOAuthStates)
      .where(
        and(
          eq(connectorOAuthStates.state, state),
          eq(connectorOAuthStates.provider, PROVIDER),
        ),
      )
      .get();
    if (!row) return undefined;
    this.db
      .delete(connectorOAuthStates)
      .where(eq(connectorOAuthStates.state, state))
      .run();
    return row;
  }

  persistConnectedSession(input: PersistConnectedSessionInput): void {
    const existingRefresh = this.getRefreshToken();
    const refreshToken = input.refreshToken?.trim()
      ? input.refreshToken
      : existingRefresh;
    this.vault.putSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN, input.accessToken);
    if (refreshToken) {
      this.vault.putSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN, refreshToken);
    }
    const expiresInSeconds = normalizeExpiresInSeconds(input.expiresInSeconds);
    this.upsertConnection({
      status: "connected",
      redirectUri: input.redirectUri,
      clientIdLast4: input.clientId.slice(-4),
      accountEmail: input.accountEmail,
      scopes: JSON.stringify(input.scopes),
      accessTokenExpiresAt:
        input.connectedAt + expiresInSeconds * 1_000,
      connectedAt: input.connectedAt,
      lastRefreshAt: null,
      lastError: null,
    });
  }

  persistRefreshedToken(input: PersistRefreshedTokenInput): void {
    this.vault.putSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN, input.accessToken);
    if (input.refreshToken?.trim()) {
      this.vault.putSecret(
        VAULT_SCOPE,
        SECRET_REFRESH_TOKEN,
        input.refreshToken,
      );
    }
    const expiresInSeconds = normalizeExpiresInSeconds(input.expiresInSeconds);
    this.db
      .update(connectorConnections)
      .set({
        status: "connected",
        accessTokenExpiresAt:
          input.refreshedAt + expiresInSeconds * 1_000,
        lastRefreshAt: input.refreshedAt,
        lastError: null,
        updatedAt: input.refreshedAt,
      })
      .where(eq(connectorConnections.provider, PROVIDER))
      .run();
  }

  clearTokens(): void {
    this.vault.deleteSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN);
    this.vault.deleteSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN);
  }

  markDisconnected(): void {
    const row = this.getConnectionRow();
    if (!row) return;
    this.db
      .update(connectorConnections)
      .set({
        status: "disconnected",
        accountEmail: null,
        scopes: null,
        accessTokenExpiresAt: null,
        connectedAt: null,
        lastRefreshAt: null,
        lastError: null,
        updatedAt: this.nowMs(),
      })
      .where(eq(connectorConnections.provider, PROVIDER))
      .run();
  }

  markNeedsReauth(message: string): void {
    const row = this.getConnectionRow();
    const now = this.nowMs();
    if (row) {
      this.db
        .update(connectorConnections)
        .set({ status: "needs_reauth", lastError: message, updatedAt: now })
        .where(eq(connectorConnections.provider, PROVIDER))
        .run();
      return;
    }
    this.db
      .insert(connectorConnections)
      .values({
        provider: PROVIDER,
        status: "needs_reauth",
        redirectUri: null,
        clientIdLast4: null,
        accountEmail: null,
        scopes: null,
        accessTokenExpiresAt: null,
        connectedAt: null,
        lastRefreshAt: null,
        lastError: message,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
}
