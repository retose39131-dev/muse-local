import type { ApiErrorBody } from "@muse/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parsePayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function fetchWithError<T>(
  path: string,
  init: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach Control Plane (${detail})`);
  }
  const payload = await parsePayload(response);
  if (!response.ok) {
    const body = payload as Partial<ApiErrorBody> | null;
    const error = body?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN_ERROR",
      error?.message ?? `Request failed with HTTP ${response.status}`,
      error?.details,
    );
  }
  return payload as T;
}

export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach Control Plane (${detail})`);
  }

  const payload = await parsePayload(response);
  if (!response.ok) {
    const body = payload as Partial<ApiErrorBody> | null;
    const error = body?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN_ERROR",
      error?.message ?? `Request failed with HTTP ${response.status}`,
      error?.details,
    );
  }
  return payload as T;
}

export async function requestText(path: string, accept: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      headers: { accept },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach Control Plane (${detail})`);
  }
  if (!response.ok) {
    const text = await response.text();
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const body = JSON.parse(text) as Partial<ApiErrorBody>;
      if (body.error?.message) message = body.error.message;
    } catch {
      // Keep fallback message.
    }
    throw new ApiError(response.status, "UNKNOWN_ERROR", message);
  }
  return await response.text();
}
