import type {
  McpServerCreateRequest,
  McpServerUpdateRequest,
  McpTransportKind,
} from "@muse/shared";
import { translateError, type Translate } from "./i18n";

export interface McpServerDraftInput {
  editingId?: string | null;
  name: string;
  transport: McpTransportKind;
  url: string;
  headersText: string;
  command: string;
  argsText: string;
  envText: string;
  clearHeaders?: boolean;
  clearEnv?: boolean;
}

export interface ValidatedMcpServerDraft {
  editingId: string | null;
  name: string;
  transport: McpTransportKind;
  url: string;
  command: string;
  args: string[];
  headers: Record<string, string>;
  env: Record<string, string>;
  hasHeaders: boolean;
  hasEnv: boolean;
  clearHeaders: boolean;
  clearEnv: boolean;
}

export type McpServerDraftValidation =
  | ({ ok: true } & ValidatedMcpServerDraft)
  | { ok: false; errorText: string };

export function parseMcpHeadersInput(
  raw: string,
  t: Translate = translateError,
): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        throw new Error(t("Each header line must use Name: Value format"));
      }
      if (typeof value !== "string") {
        throw new Error(t("Header {key} must be a string", { key }));
      }
      result[trimmedKey] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const rawLine of trimmed.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator === -1) {
      throw new Error(t("Each header line must use Name: Value format"));
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!key) {
      throw new Error(t("Each header line must use Name: Value format"));
    }
    result[key] = value;
  }
  return result;
}

export function parseMcpEnvInput(
  raw: string,
  t: Translate = translateError,
): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("Environment JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        throw new Error(t("Each environment line must use KEY=VALUE format"));
      }
      if (typeof value !== "string") {
        throw new Error(
          t("Environment value for {key} must be a string", { key }),
        );
      }
      result[trimmedKey] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const rawLine of trimmed.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf("=");
    if (separator === -1) {
      throw new Error(t("Each environment line must use KEY=VALUE format"));
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1);
    if (!key) {
      throw new Error(t("Each environment line must use KEY=VALUE format"));
    }
    result[key] = value;
  }
  return result;
}

export function parseMcpArgsInput(
  raw: string,
  t: Translate = translateError,
): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      !Array.isArray(parsed) ||
      parsed.some((item) => typeof item !== "string")
    ) {
      throw new Error(t("Arguments JSON must be an array of strings"));
    }
    return parsed as string[];
  }
  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function validateMcpServerDraft(
  input: McpServerDraftInput,
  t: Translate,
): McpServerDraftValidation {
  const name = input.name.trim();
  if (!name) {
    return { ok: false, errorText: t("Name is required.") };
  }
  const url = input.url.trim();
  const command = input.command.trim();
  if (input.transport === "stdio") {
    if (!command) {
      return {
        ok: false,
        errorText: t("Local stdio MCP servers require a command"),
      };
    }
  } else if (!url) {
    return {
      ok: false,
      errorText: t("Remote MCP servers require an HTTP or HTTPS URL"),
    };
  }

  const isStdio = input.transport === "stdio";
  let headers: Record<string, string> = {};
  let env: Record<string, string> = {};
  let args: string[] = [];
  try {
    if (isStdio) {
      env = parseMcpEnvInput(input.envText, t);
      args = parseMcpArgsInput(input.argsText, t);
    } else {
      headers = parseMcpHeadersInput(input.headersText, t);
    }
  } catch (error) {
    return {
      ok: false,
      errorText:
        error instanceof Error ? error.message : t("Something went wrong"),
    };
  }

  const hasHeaders = !isStdio && Object.keys(headers).length > 0;
  if (!isStdio && input.headersText.trim().length > 0 && !hasHeaders) {
    return {
      ok: false,
      errorText: t(
        "Enter at least one header or use Clear saved auth headers.",
      ),
    };
  }
  const hasEnv = isStdio && Object.keys(env).length > 0;
  if (isStdio && input.envText.trim().length > 0 && !hasEnv) {
    return {
      ok: false,
      errorText: t(
        "Enter at least one environment variable or use Clear saved environment secrets.",
      ),
    };
  }

  return {
    ok: true,
    editingId: input.editingId ?? null,
    name,
    transport: input.transport,
    url,
    command,
    args,
    headers,
    env,
    hasHeaders,
    hasEnv,
    clearHeaders: input.clearHeaders === true,
    clearEnv: input.clearEnv === true,
  };
}

export function buildMcpServerCreateRequest(
  validated: ValidatedMcpServerDraft,
): McpServerCreateRequest {
  if (validated.transport === "stdio") {
    return {
      name: validated.name,
      transport: "stdio",
      command: validated.command,
      args: validated.args,
      ...(validated.hasEnv ? { env: validated.env } : {}),
    };
  }
  return {
    name: validated.name,
    transport: validated.transport,
    url: validated.url,
    ...(validated.hasHeaders ? { headers: validated.headers } : {}),
  };
}

export function buildMcpServerUpdateRequest(
  validated: ValidatedMcpServerDraft,
): McpServerUpdateRequest {
  if (validated.transport === "stdio") {
    return {
      name: validated.name,
      transport: "stdio",
      command: validated.command,
      args: validated.args,
      ...(validated.hasEnv
        ? { env: validated.env }
        : validated.clearEnv
          ? { env: null }
          : {}),
    };
  }
  return {
    name: validated.name,
    transport: validated.transport,
    url: validated.url,
    ...(validated.hasHeaders
      ? { headers: validated.headers }
      : validated.clearHeaders
        ? { headers: null }
        : {}),
  };
}
