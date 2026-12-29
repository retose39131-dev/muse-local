import type { Page } from "playwright-core";
import {
  evaluateSensitivePageFields,
  type EvalElement,
  type EvalRoot,
} from "./a11y-sensitive-eval.js";

export type { EvalElement, EvalRoot };

export const REDACTED_VALUE = "[redacted]";

export const SENSITIVE_FIELD_SELECTOR =
  'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], [type="password"], [autocomplete*="password"], [autocomplete="one-time-code"], [data-muse-sensitive], [data-sensitive]';

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function normalizeIdentifier(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function maskValues(text: string, sensitiveValues: ReadonlySet<string>): string {
  if (sensitiveValues.size === 0 || text.length === 0) return text;
  const ordered = [...sensitiveValues]
    .filter((value) => value.length > 0)
    .sort((a, b) => b.length - a.length);
  let result = text;
  for (const value of ordered) {
    if (result.includes(value)) {
      result = result.split(value).join(REDACTED_VALUE);
    }
  }
  return result;
}

export function maskSensitiveValues(
  text: string,
  sensitiveValues: ReadonlySet<string>,
): string {
  return maskValues(text, sensitiveValues);
}

export interface SensitivePageInfo {
  values: Set<string>;
  identifiers: Set<string>;
}

/**
 * Collects every sensitive input field (password, autocomplete password/OTP
 * or explicitly marked) together with its identifiers and plaintext value in a
 * single page evaluate round trip.
 */
export async function collectSensitivePageInfo(
  page: Page,
): Promise<SensitivePageInfo> {
  const values = new Set<string>();
  const identifiers = new Set<string>();
  let result: unknown;
  try {
    result = await page.evaluate(
      evaluateSensitivePageFields,
      SENSITIVE_FIELD_SELECTOR,
    );
  } catch {
    return { values, identifiers };
  }
  if (!Array.isArray(result)) return { values, identifiers };
  for (const item of result) {
    const record = asRecord(item);
    if (!record) continue;
    const value = asString(record.value);
    if (value && value.length > 0) values.add(value);
    const found = record.identifiers;
    if (!Array.isArray(found)) continue;
    for (const raw of found) {
      const identifier = normalizeIdentifier(asString(raw) ?? "");
      if (identifier) identifiers.add(identifier);
    }
  }
  return { values, identifiers };
}
