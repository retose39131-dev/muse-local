import type {
  WebhookCreateRequest,
  WebhookUpdateRequest,
} from "@muse/shared";
import { translateError, type Translate } from "./i18n";
import { parseVaultHeadersInput } from "./vault-headers";

export interface WebhookDraftInput {
  editingId?: string | null;
  name: string;
  url: string;
  template: string;
  headersText: string;
  clearHeaders?: boolean;
}

export interface ValidatedWebhookDraft {
  editingId: string | null;
  name: string;
  url: string;
  template: string;
  headers: Record<string, string>;
  hasHeaders: boolean;
  clearHeaders: boolean;
}

export type WebhookDraftValidation =
  | ({ ok: true } & ValidatedWebhookDraft)
  | { ok: false; errorText: string };

function isHttpOrHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateWebhookDraft(
  input: WebhookDraftInput,
  t: Translate = translateError,
): WebhookDraftValidation {
  const name = input.name.trim();
  const url = input.url.trim();
  if (!name || !url) {
    return {
      ok: false,
      errorText: t("Webhook name and URL are required."),
    };
  }
  if (!isHttpOrHttpsUrl(url)) {
    return {
      ok: false,
      errorText: t("Webhook URL must use http or https"),
    };
  }
  let headers: Record<string, string>;
  try {
    headers = parseVaultHeadersInput(input.headersText, t);
  } catch (error) {
    return {
      ok: false,
      errorText:
        error instanceof Error ? error.message : t("Something went wrong"),
    };
  }
  const hasHeaders = Object.keys(headers).length > 0;
  if (input.headersText.trim().length > 0 && !hasHeaders) {
    return {
      ok: false,
      errorText: t(
        "Enter at least one header or use Clear saved auth headers.",
      ),
    };
  }
  const emptyHeader = Object.entries(headers).find(
    ([, value]) => value.trim().length === 0,
  );
  if (emptyHeader) {
    return {
      ok: false,
      errorText: t("Header {key} value cannot be empty.", {
        key: emptyHeader[0],
      }),
    };
  }
  return {
    ok: true,
    editingId: input.editingId ?? null,
    name,
    url,
    template: input.template.trim(),
    headers,
    hasHeaders,
    clearHeaders: input.clearHeaders === true,
  };
}

export function buildWebhookCreateRequest(
  validated: ValidatedWebhookDraft,
): WebhookCreateRequest {
  return {
    name: validated.name,
    url: validated.url,
    template: validated.template || null,
    ...(validated.hasHeaders ? { headers: validated.headers } : {}),
  };
}

export function buildWebhookUpdateRequest(
  validated: ValidatedWebhookDraft,
): WebhookUpdateRequest {
  return {
    name: validated.name,
    url: validated.url,
    template: validated.template || null,
    ...(validated.hasHeaders
      ? { headers: validated.headers }
      : validated.clearHeaders
        ? { headers: null }
        : {}),
  };
}
