import { randomBytes } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import {
  GOOGLE_WORKSPACE_CONNECTOR_ID,
  type GoogleCredentialsRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { connectorConnections, connectorOAuthStates } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  GOOGLE_WORKSPACE_SCOPES,
  GoogleApiError,
  type GoogleTokenResponse,
  type GoogleWorkspaceEndpoints,
} from "./google-transport.js";

const PROVIDER = GOOGLE_WORKSPACE_CONNECTOR_ID;
const VAULT_SCOPE = "connector_google";
const SECRET_CLIENT_ID = "client_id";
const SECRET_CLIENT_SECRET = "client_secret";
const SECRET_REFRESH_TOKEN = "refresh_token";
const SECRET_ACCESS_TOKEN = "access_token";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TOKEN_REFRESH_SKEW_MS = 60 * 1000;

export type ConnectionRow = typeof connectorConnections.$inferSelect;

export class ConnectorError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
  }
}

export interface GoogleOAuthApi {
  exchangeAuthorizationCode(
    input: {
      clientId: string;
      clientSecret: string;
      code: string;
      redirectUri: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse>;
  refreshAccessToken(
    input: {
      clientId: string;
      clientSecret: string;
      refreshToken: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse>;
  revokeToken(token: string, signal?: AbortSignal): Promise<void>;
  fetchUserInfo(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<{ email: string | null }>;
}

export interface GoogleOAuthSessionOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  api: GoogleOAuthApi;
  endpoints: GoogleWorkspaceEndpoints;
  onNeedsReauth?: (message: string) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export class GoogleOAuthSession {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly api: GoogleOAuthApi;
  private readonly endpoints: GoogleWorkspaceEndpoints;
  private readonly onNeedsReauth?: (message: string) => void;
  private refreshInFlight: Promise<string> | null = null;

  constructor(options: GoogleOAuthSessionOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
    this.api = options.api;
    this.endpoints = options.endpoints;
    this.onNeedsReauth = options.onNeedsReauth;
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

  saveCredentials(input: GoogleCredentialsRequest): void {
    const trimmedId = input.clientId.trim();
    const trimmedSecret = input.clientSecret.trim();
    if (!trimmedId || !trimmedSecret) {
      throw new AppError(
        400,
        "GOOGLE_CREDENTIALS_INVALID",
        "Google OAuth Client ID and Client Secret are required",
      );
    }
    const existing = this.getConnectionRow();
    const requestedRedirect =
      input.redirectUri === undefined
        ? existing?.redirectUri ?? null
        : input.redirectUri.trim()
          ? input.redirectUri.trim()
          : null;
    this.vault.putSecret(VAULT_SCOPE, SECRET_CLIENT_ID, trimmedId);
    this.vault.putSecret(VAULT_SCOPE, SECRET_CLIENT_SECRET, trimmedSecret);
    this.upsertConnection({
      status: existing?.status ?? "disconnected",
      redirectUri: requestedRedirect,
      clientIdLast4: trimmedId.slice(-4),
      accountEmail: existing?.accountEmail ?? null,
      scopes: existing?.scopes ?? null,
      accessTokenExpiresAt: existing?.accessTokenExpiresAt ?? null,
      connectedAt: existing?.connectedAt ?? null,
      lastRefreshAt: existing?.lastRefreshAt ?? null,
      lastError: existing?.lastError ?? null,
    });
  }

  beginAuthorization(defaultRedirectUri: string): string {
    const credentials = this.getCredentials();
    if (!credentials) {
      throw new AppError(
        400,
        "GOOGLE_NOT_CONFIGURED",
        "Save your Google OAuth Client ID and Client Secret before connecting",
      );
    }
    const now = this.nowMs();
    this.db
      .delete(connectorOAuthStates)
      .where(lte(connectorOAuthStates.expiresAt, now))
      .run();
    const row = this.getConnectionRow();
    const redirectUri = row?.redirectUri ?? defaultRedirectUri;
    const state = randomBytes(24).toString("hex");
    this.db
      .insert(connectorOAuthStates)
      .values({
        state,
        provider: PROVIDER,
        redirectUri,
        createdAt: now,
        expiresAt: now + OAUTH_STATE_TTL_MS,
      })
      .run();
    const url = new URL(this.endpoints.authorizeUrl);
    url.searchParams.set("client_id", credentials.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", GOOGLE_WORKSPACE_SCOPES.join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", state);
    return url.toString();
  }

  async completeAuthorization(input: {
    state: string | undefined;
    code: string | undefined;
    error: string | undefined;
  }): Promise<void> {
    const state = input.state?.trim();
    if (!state) {
      throw new AppError(
        400,
        "OAUTH_STATE_INVALID",
        "Missing OAuth state parameter",
      );
    }
    const stateRow = this.db
      .select()
      .from(connectorOAuthStates)
      .where(
        and(
          eq(connectorOAuthStates.state, state),
          eq(connectorOAuthStates.provider, PROVIDER),
        ),
      )
      .get();
    if (!stateRow) {
      throw new AppError(
        400,
        "OAUTH_STATE_INVALID",
        "OAuth state is invalid or has already been used",
      );
    }
    this.db
      .delete(connectorOAuthStates)
      .where(eq(connectorOAuthStates.state, state))
      .run();
    const now = this.nowMs();
    if (stateRow.expiresAt <= now) {
      throw new AppError(
        400,
        "OAUTH_STATE_EXPIRED",
        "OAuth authorization request expired; start the connection again",
      );
    }
    if (input.error) {
      throw new AppError(
        400,
        "GOOGLE_OAUTH_DENIED",
        `Google authorization was denied: ${input.error}`,
      );
    }
    const code = input.code?.trim();
    if (!code) {
      throw new AppError(
        400,
        "GOOGLE_OAUTH_CODE_MISSING",
        "Google authorization callback did not include a code",
      );
    }
    const credentials = this.getCredentials();
    if (!credentials) {
      throw new AppError(
        400,
        "GOOGLE_NOT_CONFIGURED",
        "Google OAuth credentials are missing from the Vault",
      );
    }

    let token;
    try {
      token = await this.api.exchangeAuthorizationCode({
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
        code,
        redirectUri: stateRow.redirectUri,
      });
    } catch (error) {
      throw new AppError(
        400,
        "GOOGLE_TOKEN_EXCHANGE_FAILED",
        `Google OAuth token exchange failed: ${errorMessage(error)}`,
      );
    }
    if (!token.access_token) {
      throw new AppError(
        400,
        "GOOGLE_TOKEN_EXCHANGE_FAILED",
        "Google OAuth token response did not include an access token",
      );
    }
    const existingRefresh = this.vault.getSecret(
      VAULT_SCOPE,
      SECRET_REFRESH_TOKEN,
    );
    const refreshToken = token.refresh_token?.trim()
      ? token.refresh_token
      : existingRefresh;
    this.vault.putSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN, token.access_token);
    if (refreshToken) {
      this.vault.putSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN, refreshToken);
    }
    let accountEmail: string | null = null;
    try {
      const userInfo = await this.api.fetchUserInfo(token.access_token);
      accountEmail = userInfo.email;
    } catch {
      accountEmail = null;
    }
    const expiresInSeconds =
      typeof token.expires_in === "number" &&
      Number.isFinite(token.expires_in) &&
      token.expires_in > 0
        ? token.expires_in
        : 3_600;
    const scopes = token.scope?.trim()
      ? token.scope.split(/\s+/).filter(Boolean)
      : [...GOOGLE_WORKSPACE_SCOPES];
    this.upsertConnection({
      status: "connected",
      redirectUri: stateRow.redirectUri,
      clientIdLast4: credentials.clientId.slice(-4),
      accountEmail,
      scopes: JSON.stringify(scopes),
      accessTokenExpiresAt: now + expiresInSeconds * 1_000,
      connectedAt: now,
      lastRefreshAt: null,
      lastError: null,
    });
  }

  async disconnect(signal?: AbortSignal): Promise<void> {
    this.refreshInFlight = null;
    const token =
      this.vault.getSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN) ??
      this.vault.getSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN);
    if (token) {
      try {
        await this.api.revokeToken(token, signal);
      } catch {
        // Revocation is best-effort; local disconnect must still complete.
      }
    }
    this.vault.deleteSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN);
    this.vault.deleteSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN);
    const row = this.getConnectionRow();
    if (row) {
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
  }

  private markNeedsReauth(message: string): void {
    const row = this.getConnectionRow();
    const now = this.nowMs();
    if (row) {
      this.db
        .update(connectorConnections)
        .set({ status: "needs_reauth", lastError: message, updatedAt: now })
        .where(eq(connectorConnections.provider, PROVIDER))
        .run();
    } else {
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
    try {
      this.onNeedsReauth?.(message);
    } catch {
      // Listener failures must not hide the reauthorization state.
    }
  }

  private async getValidAccessToken(
    signal?: AbortSignal,
    forceRefresh = false,
  ): Promise<string> {
    const row = this.getConnectionRow();
    if (!row || row.status === "disconnected") {
      throw new ConnectorError(
        "GOOGLE_NOT_CONNECTED",
        "Google Workspace is not connected. Connect it from the Connectors page.",
      );
    }
    if (row.status === "needs_reauth") {
      throw new ConnectorError(
        "GOOGLE_REAUTH_REQUIRED",
        row.lastError
          ? `Google Workspace needs to be reconnected: ${row.lastError}`
          : "Google Workspace authorization expired. Reconnect it from the Connectors page.",
      );
    }
    const now = this.nowMs();
    const existingAccess = this.vault.getSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN);
    if (
      !forceRefresh &&
      existingAccess &&
      row.accessTokenExpiresAt !== null &&
      row.accessTokenExpiresAt - ACCESS_TOKEN_REFRESH_SKEW_MS > now
    ) {
      return existingAccess;
    }

    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    const credentials = this.getCredentials();
    if (!credentials) {
      const message =
        "Google OAuth client credentials are missing from the Vault";
      this.markNeedsReauth(message);
      throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
    }
    const refreshToken = this.vault.getSecret(VAULT_SCOPE, SECRET_REFRESH_TOKEN);
    if (!refreshToken) {
      const message =
        "No Google refresh token is stored; reconnect Google Workspace";
      this.markNeedsReauth(message);
      throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
    }

    const runRefresh = (async () => {
      let token;
      try {
        token = await this.api.refreshAccessToken(
          {
            clientId: credentials.clientId,
            clientSecret: credentials.clientSecret,
            refreshToken,
          },
          signal,
        );
      } catch (error) {
        const message = `Google token refresh failed: ${errorMessage(error)}`;
        this.markNeedsReauth(message);
        throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
      }
      if (!token.access_token) {
        const message = "Google token refresh did not return an access token";
        this.markNeedsReauth(message);
        throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
      }
      const refreshedAt = this.nowMs();
      const expiresInSeconds =
        typeof token.expires_in === "number" &&
        Number.isFinite(token.expires_in) &&
        token.expires_in > 0
          ? token.expires_in
          : 3_600;
      this.vault.putSecret(VAULT_SCOPE, SECRET_ACCESS_TOKEN, token.access_token);
      if (token.refresh_token?.trim()) {
        this.vault.putSecret(
          VAULT_SCOPE,
          SECRET_REFRESH_TOKEN,
          token.refresh_token,
        );
      }
      this.db
        .update(connectorConnections)
        .set({
          status: "connected",
          accessTokenExpiresAt: refreshedAt + expiresInSeconds * 1_000,
          lastRefreshAt: refreshedAt,
          lastError: null,
          updatedAt: refreshedAt,
        })
        .where(eq(connectorConnections.provider, PROVIDER))
        .run();
      return token.access_token;
    })();
    this.refreshInFlight = runRefresh;
    try {
      return await runRefresh;
    } finally {
      if (this.refreshInFlight === runRefresh) {
        this.refreshInFlight = null;
      }
    }
  }

  async withAccessToken<T>(
    operation: (accessToken: string) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const accessToken = await this.getValidAccessToken(signal);
    try {
      return await operation(accessToken);
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 401) {
        const refreshed = await this.getValidAccessToken(signal, true);
        try {
          return await operation(refreshed);
        } catch (retryError) {
          if (
            retryError instanceof GoogleApiError &&
            retryError.status === 401
          ) {
            const message = "Google rejected the access token (HTTP 401)";
            this.markNeedsReauth(message);
            throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
          }
          throw retryError;
        }
      }
      throw error;
    }
  }
}
