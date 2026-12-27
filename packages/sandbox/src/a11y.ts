import type { Page } from "playwright-core";
import {
  SANDBOX_BROWSER_A11Y_STATE_KEYS,
  type SandboxBrowserA11yNode,
  type SandboxBrowserA11ySnapshot,
  type SandboxBrowserA11yStateKey,
  type SandboxBrowserA11yStateValue,
} from "@muse/shared";
import {
  REDACTED_VALUE,
  asRecord,
  asString,
  collectSensitivePageInfo,
  maskSensitiveValues,
  normalizeIdentifier,
  type SensitivePageInfo,
} from "./a11y-sensitive.js";
import {
  captureRawNodes,
  renderAccessibilityTree,
} from "./a11y-parser.js";

export { maskSensitiveValues };
export { renderAccessibilityTree };

const SENSITIVE_FORM_ROLES = new Set([
  "textbox",
  "searchbox",
  "combobox",
  "spinbutton",
]);

function nodeIsSensitive(
  record: Record<string, unknown>,
  info: SensitivePageInfo,
): boolean {
  const role = asString(record.role)?.trim().toLowerCase();
  if (role === "text") return false;
  const rawValue = asString(record.text);
  if (rawValue && info.values.has(rawValue)) return true;
  const rawName = asString(record.name);
  if (
    rawName &&
    role &&
    SENSITIVE_FORM_ROLES.has(role) &&
    info.identifiers.has(normalizeIdentifier(rawName))
  ) {
    return true;
  }
  return false;
}

function normalizeNode(
  raw: unknown,
  sensitiveInfo: SensitivePageInfo,
  sensitiveValues: ReadonlySet<string>,
): SandboxBrowserA11yNode {
  if (typeof raw === "string") {
    return {
      role: "text",
      name: null,
      value: maskSensitiveValues(raw, sensitiveValues),
      ref: null,
      states: {},
      children: [],
    };
  }
  const record = asRecord(raw) ?? {};
  const role =
    asString(record.role)?.trim() || (record.text !== undefined ? "text" : "generic");
  const ref = asString(record.ref);
  const sensitive = nodeIsSensitive(record, sensitiveInfo);
  const rawName = asString(record.name);
  const rawValue = asString(record.text);
  const name = rawName !== null ? maskSensitiveValues(rawName, sensitiveValues) : null;
  const value = sensitive
    ? REDACTED_VALUE
    : rawValue !== null
      ? maskSensitiveValues(rawValue, sensitiveValues)
      : null;
  const states: Partial<
    Record<SandboxBrowserA11yStateKey, SandboxBrowserA11yStateValue>
  > = {};
  for (const key of SANDBOX_BROWSER_A11Y_STATE_KEYS) {
    const rawState = record[key];
    if (typeof rawState === "boolean" || typeof rawState === "number") {
      states[key] = rawState;
    }
  }
  const childrenRaw = Array.isArray(record.children) ? record.children : [];
  const children = childrenRaw.map((child) =>
    normalizeNode(child, sensitiveInfo, sensitiveValues),
  );
  return {
    role,
    name,
    value,
    ref,
    states,
    children,
  };
}

export async function captureAccessibilitySnapshot(
  page: Page,
  options: { maxChars: number; sensitiveValues?: Set<string> } = {
    maxChars: 20_000,
  },
): Promise<{ snapshot: SandboxBrowserA11ySnapshot; sensitiveValues: Set<string> }> {
  const rawNodes = await captureRawNodes(page);
  const sensitiveInfo = await collectSensitivePageInfo(page);
  const sensitiveValues = options.sensitiveValues ?? new Set<string>();
  for (const value of sensitiveInfo.values) sensitiveValues.add(value);
  const nodes = rawNodes.map((node) =>
    normalizeNode(node, sensitiveInfo, sensitiveValues),
  );
  let text = renderAccessibilityTree(nodes);
  if (options.maxChars > 0 && text.length > options.maxChars) {
    text = `${text.slice(0, options.maxChars)}\n…[accessibility tree truncated]`;
  }
  return {
    snapshot: { nodes, text },
    sensitiveValues,
  };
}
