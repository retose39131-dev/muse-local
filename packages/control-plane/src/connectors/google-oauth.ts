import type { GoogleCredentialsRequest } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  GoogleApiError,
  GOOGLE_WORKSPACE_SCOPES,
  type GoogleTokenResponse,
  type GoogleWorkspaceEndpoints,
} from "./google-transport.js";
import { GoogleOAuthStore, type ConnectionRow } from "./google-oauth-store.js";

export type { ConnectionRow } from "./google-oauth-store.js";

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TOKEN_REFRESH_SKEW_MS = 60 * 1000;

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
    input: { clientId: string; clientSecret: string; code: string; redirectUri: string },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse>;
  refreshAccessToken(
    input: { clientId: string; clientSecret: string; refreshToken: string },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse>;
  revokeToken(token: string, signal?: AbortSignal): Promise<void>;
  fetchUserInfo(accessToken: string, signal?: AbortSignal): Promise<{ email: string | null }>;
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
  private readonly store: GoogleOAuthStore;
  private readonly clock: () => Date;
  private readonly api: GoogleOAuthApi;
  private readonly endpoints: GoogleWorkspaceEndpoints;
  private readonly onNeedsReauth?: (message: string) => void;
  private refreshInFlight: Promise<string> | null = null;
  private authGeneration = 0;

  constructor(options: GoogleOAuthSessionOptions) {
    this.store = new GoogleOAuthStore({
      db: options.db,
      vault: options.vault,
      clock: options.clock,
    });
    this.clock = options.clock;
    this.api = options.api;
    this.endpoints = options.endpoints;
    this.onNeedsReauth = options.onNeedsReauth;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getConnectionRow(): ConnectionRow | undefined {
    return this.store.getConnectionRow();
  }

  getCredentials(): { clientId: string; clientSecret: string } | null {
    return this.store.getCredentials();
  }

  saveCredentials(input: GoogleCredentialsRequest): void {
    const trimmedId = input.clientId.trim();
    const trimmedSecret = input.clientSecret.trim();
    if (!trimmedId || !trimmedSecret) {
      throw new AppError(400, "GOOGLE_CREDENTIALS_INVALID", "Google OAuth Client ID and Client Secret are required");
    }
    const existing = this.store.getConnectionRow();
    const requestedRedirect =
      input.redirectUri === undefined
        ? existing?.redirectUri ?? null
        : input.redirectUri.trim()
          ? input.redirectUri.trim()
          : null;
    this.authGeneration += 1;
    this.refreshInFlight = null;
    this.store.saveCredentials({ clientId: trimmedId, clientSecret: trimmedSecret, redirectUri: requestedRedirect });
  }

  beginAuthorization(defaultRedirectUri: string): string {
    const credentials = this.getCredentials();
    if (!credentials) {
      throw new AppError(400, "GOOGLE_NOT_CONFIGURED", "Save your Google OAuth Client ID and Client Secret before connecting");
    }
    const redirectUri = this.store.getConnectionRow()?.redirectUri ?? defaultRedirectUri;
    const state = this.store.createOAuthState({ redirectUri, ttlMs: OAUTH_STATE_TTL_MS });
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
      throw new AppError(400, "OAUTH_STATE_INVALID", "Missing OAuth state parameter");
    }
    const stateRow = this.store.consumeOAuthState(state);
    if (!stateRow) {
      throw new AppError(400, "OAUTH_STATE_INVALID", "OAuth state is invalid or has already been used");
    }
    const now = this.nowMs();
    if (stateRow.expiresAt <= now) {
      throw new AppError(400, "OAUTH_STATE_EXPIRED", "OAuth authorization request expired; start the connection again");
    }
    if (input.error) {
      throw new AppError(400, "GOOGLE_OAUTH_DENIED", `Google authorization was denied: ${input.error}`);
    }
    const code = input.code?.trim();
    if (!code) {
      throw new AppError(400, "GOOGLE_OAUTH_CODE_MISSING", "Google authorization callback did not include a code");
    }
    const credentials = this.getCredentials();
    if (!credentials) {
      throw new AppError(400, "GOOGLE_NOT_CONFIGURED", "Google OAuth credentials are missing from the Vault");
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
      throw new AppError(400, "GOOGLE_TOKEN_EXCHANGE_FAILED", `Google OAuth token exchange failed: ${errorMessage(error)}`);
    }
    if (!token.access_token) {
      throw new AppError(400, "GOOGLE_TOKEN_EXCHANGE_FAILED", "Google OAuth token response did not include an access token");
    }
    let accountEmail: string | null = null;
    try {
      accountEmail = (await this.api.fetchUserInfo(token.access_token)).email;
    } catch {
      accountEmail = null;
    }
    const scopes = token.scope?.trim() ? token.scope.split(/\s+/).filter(Boolean) : [...GOOGLE_WORKSPACE_SCOPES];
    this.authGeneration += 1;
    this.refreshInFlight = null;
    this.store.persistConnectedSession({
      redirectUri: stateRow.redirectUri,
      clientId: credentials.clientId,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      accountEmail,
      scopes,
      expiresInSeconds: token.expires_in,
      connectedAt: now,
    });
  }

  async disconnect(signal?: AbortSignal): Promise<void> {
    this.authGeneration += 1;
    this.refreshInFlight = null;
    const token = this.store.getRefreshToken() ?? this.store.getAccessToken();
    if (token) {
      try {
        await this.api.revokeToken(token, signal);
      } catch {
        // Best-effort revocation; local disconnect still completes.
      }
    }
    this.store.clearTokens();
    this.store.markDisconnected();
  }

  private markNeedsReauth(message: string): void {
    this.store.markNeedsReauth(message);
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
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    const row = this.getConnectionRow();
    if (!row || row.status === "disconnected") {
      throw new ConnectorError("GOOGLE_NOT_CONNECTED", "Google Workspace is not connected. Connect it from the Connectors page.");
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
    const existingAccess = this.store.getAccessToken();
    if (
      !forceRefresh &&
      existingAccess &&
      row.accessTokenExpiresAt !== null &&
      row.accessTokenExpiresAt - ACCESS_TOKEN_REFRESH_SKEW_MS > now
    ) {
      return existingAccess;
    }

    if (this.refreshInFlight) return this.refreshInFlight;

    const credentials = this.getCredentials();
    if (!credentials) {
      const message = "Google OAuth client credentials are missing from the Vault";
      this.markNeedsReauth(message);
      throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
    }
    const refreshToken = this.store.getRefreshToken();
    if (!refreshToken) {
      const message = "No Google refresh token is stored; reconnect Google Workspace";
      this.markNeedsReauth(message);
      throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
    }

    const generation = this.authGeneration;
    const runRefresh = (async () => {
      let token;
      try {
        token = await this.api.refreshAccessToken({
          clientId: credentials.clientId,
          clientSecret: credentials.clientSecret,
          refreshToken,
        });
      } catch (error) {
        if (generation !== this.authGeneration) {
          throw new ConnectorError("GOOGLE_NOT_CONNECTED", "Google Workspace was disconnected during token refresh.");
        }
        if (error instanceof Error && error.name === "AbortError") throw error;
        const message = `Google token refresh failed: ${errorMessage(error)}`;
        this.markNeedsReauth(message);
        throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
      }
      if (generation !== this.authGeneration) {
        throw new ConnectorError("GOOGLE_NOT_CONNECTED", "Google Workspace was disconnected during token refresh.");
      }
      if (!token.access_token) {
        const message = "Google token refresh did not return an access token";
        this.markNeedsReauth(message);
        throw new ConnectorError("GOOGLE_REAUTH_REQUIRED", message);
      }
      this.store.persistRefreshedToken({
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresInSeconds: token.expires_in,
        refreshedAt: this.nowMs(),
      });
      return token.access_token;
    })();
    this.refreshInFlight = runRefresh;
    try {
      return await runRefresh;
    } finally {
      if (this.refreshInFlight === runRefresh) this.refreshInFlight = null;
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
