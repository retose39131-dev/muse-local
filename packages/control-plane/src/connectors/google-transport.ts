export interface GoogleWorkspaceEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  userInfoUrl: string;
  gmailBaseUrl: string;
  calendarBaseUrl: string;
}

export const DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS: GoogleWorkspaceEndpoints = {
  authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  revokeUrl: "https://oauth2.googleapis.com/revoke",
  userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
  gmailBaseUrl: "https://gmail.googleapis.com/gmail/v1/users/me",
  calendarBaseUrl: "https://www.googleapis.com/calendar/v3",
};

export const GOOGLE_WORKSPACE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar",
] as const;

export function resolveGoogleWorkspaceEndpoints(
  overrides: Partial<GoogleWorkspaceEndpoints> = {},
): GoogleWorkspaceEndpoints {
  return {
    ...DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS,
    ...Object.fromEntries(
      Object.entries(overrides).filter(
        ([, value]) => typeof value === "string" && value.trim().length > 0,
      ),
    ),
  };
}

export class GoogleApiError extends Error {
  readonly status: number;
  readonly details: string;

  constructor(status: number, message: string, details = "") {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
    this.details = details;
  }
}

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  id_token?: string;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  return signal ?? AbortSignal.timeout(15_000);
}

async function parseResponse<T>(
  response: Response,
  context: string,
): Promise<T> {
  const text = await response.text();
  let payload: unknown = null;
  if (text.length > 0) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const record = asRecord(payload);
    const error = asRecord(record.error);
    const message =
      asString(error.message) ??
      asString(record.error_description) ??
      asString(record.error) ??
      (typeof payload === "string" ? payload : "") ??
      "";
    throw new GoogleApiError(
      response.status,
      `${context} failed with HTTP ${response.status}${message ? `: ${message}` : ""}`,
      text.slice(0, 1_000),
    );
  }
  return (payload ?? {}) as T;
}

export interface GoogleRequestInput {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  context: string;
  signal?: AbortSignal;
}

export class GoogleTransport {
  readonly endpoints: GoogleWorkspaceEndpoints;

  constructor(endpoints: GoogleWorkspaceEndpoints) {
    this.endpoints = endpoints;
  }

  baseUrl(base: string, path: string): string {
    return `${base.replace(/\/+$/, "")}${path}`;
  }

  async request<T>(input: GoogleRequestInput): Promise<T> {
    let response: Response;
    try {
      response = await fetch(input.url, {
        method: input.method ?? "GET",
        headers: {
          accept: "application/json",
          ...(input.headers ?? {}),
        },
        ...(input.body !== undefined ? { body: input.body } : {}),
        signal: requestSignal(input.signal),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new GoogleApiError(0, `${input.context} request failed: ${message}`);
    }
    return parseResponse<T>(response, input.context);
  }

  async exchangeAuthorizationCode(
    input: {
      clientId: string;
      clientSecret: string;
      code: string;
      redirectUri: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
    });
    return this.request<GoogleTokenResponse>({
      url: this.endpoints.tokenUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token exchange",
      signal,
    });
  }

  async refreshAccessToken(
    input: {
      clientId: string;
      clientSecret: string;
      refreshToken: string;
    },
    signal?: AbortSignal,
  ): Promise<GoogleTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    });
    return this.request<GoogleTokenResponse>({
      url: this.endpoints.tokenUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token refresh",
      signal,
    });
  }

  async revokeToken(token: string, signal?: AbortSignal): Promise<void> {
    const body = new URLSearchParams({ token });
    await this.request<Record<string, unknown>>({
      url: this.endpoints.revokeUrl,
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      context: "Google OAuth token revocation",
      signal,
    });
  }

  async fetchUserInfo(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<{ email: string | null }> {
    const payload = await this.request<Record<string, unknown>>({
      url: this.endpoints.userInfoUrl,
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Google userinfo",
      signal,
    });
    return { email: asString(payload.email) };
  }
}
