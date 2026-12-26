import type { Page } from "playwright-core";
import {
  SANDBOX_BROWSER_A11Y_STATE_KEYS,
  type SandboxBrowserA11yNode,
  type SandboxBrowserA11ySnapshot,
  type SandboxBrowserA11yStateKey,
  type SandboxBrowserA11yStateValue,
} from "@muse/shared";

const REDACTED_VALUE = "[redacted]";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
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

async function collectSensitivePageValues(page: Page): Promise<Set<string>> {
  const values = new Set<string>();
  const evaluate = (page as unknown as {
    evaluate?: (fn: () => unknown) => Promise<unknown>;
  }).evaluate;
  if (typeof evaluate !== "function") return values;
  try {
    const result = await evaluate.call(page, () => {
      const doc = (
        globalThis as unknown as {
          document?: {
            querySelectorAll: (selector: string) => ArrayLike<unknown>;
          };
        }
      ).document;
      if (!doc) return [];
      const nodes = Array.from(
        doc.querySelectorAll(
          'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], [data-muse-sensitive]',
        ),
      );
      return nodes
        .map((node) => {
          const value = (node as { value?: unknown }).value;
          return typeof value === "string" ? value : "";
        })
        .filter((value) => value.length > 0);
    });
    if (Array.isArray(result)) {
      for (const value of result) {
        if (typeof value === "string" && value.length > 0) values.add(value);
      }
    }
  } catch {
    // Masking is best-effort when a page is mid-navigation.
  }
  return values;
}

function collectRawRefs(rawNodes: unknown[]): string[] {
  const refs: string[] = [];
  const visit = (node: unknown): void => {
    const record = asRecord(node);
    if (!record) return;
    const ref = asString(record.ref);
    if (ref) refs.push(ref);
    const children = Array.isArray(record.children) ? record.children : [];
    for (const child of children) visit(child);
  };
  for (const node of rawNodes) visit(node);
  return refs;
}

async function collectSensitiveRefs(
  page: Page,
  rawNodes: unknown[],
): Promise<{ refs: Set<string>; values: Set<string> }> {
  const refs = new Set<string>();
  const values = await collectSensitivePageValues(page);
  const candidateRefs = collectRawRefs(rawNodes);
  if (candidateRefs.length === 0) return { refs, values };
  const outcome = await Promise.all(
    candidateRefs.map(async (ref) => {
      try {
        const locator = page.locator(`aria-ref=${ref}`);
        const info = await locator.evaluate((node) => {
          const element = node as {
            tagName?: string;
            type?: string;
            value?: unknown;
            getAttribute?: (name: string) => string | null;
            hasAttribute?: (name: string) => boolean;
          };
          const tag = element.tagName?.toLowerCase() ?? "";
          if (tag !== "input" && tag !== "textarea" && tag !== "select") {
            return null;
          }
          const type =
            tag === "input"
              ? String(element.type || "").toLowerCase()
              : "";
          const autocomplete = (
            element.getAttribute?.("autocomplete") ?? ""
          ).toLowerCase();
          const sensitive =
            type === "password" ||
            autocomplete.includes("password") ||
            autocomplete.split(/\s+/).includes("one-time-code") ||
            element.hasAttribute?.("data-muse-sensitive") === true;
          if (!sensitive) return null;
          return {
            value: typeof element.value === "string" ? element.value : "",
          };
        });
        return { ref, value: info?.value ?? null };
      } catch {
        return { ref, value: null };
      }
    }),
  );
  for (const item of outcome) {
    if (item.value === null) continue;
    refs.add(item.ref);
    if (item.value.length > 0) values.add(item.value);
  }
  return { refs, values };
}

function normalizeNode(
  raw: unknown,
  sensitiveRefs: ReadonlySet<string>,
  sensitiveValues: ReadonlySet<string>,
): SandboxBrowserA11yNode {
  if (typeof raw === "string") {
    return {
      role: "text",
      name: null,
      value: maskValues(raw, sensitiveValues),
      ref: null,
      states: {},
      children: [],
    };
  }
  const record = asRecord(raw) ?? {};
  const role =
    asString(record.role)?.trim() || (record.text !== undefined ? "text" : "generic");
  const ref = asString(record.ref);
  const sensitive = ref !== null && sensitiveRefs.has(ref);
  const rawName = asString(record.name);
  const rawValue = asString(record.text);
  const name = rawName !== null ? maskValues(rawName, sensitiveValues) : null;
  const value = sensitive
    ? REDACTED_VALUE
    : rawValue !== null
      ? maskValues(rawValue, sensitiveValues)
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
    normalizeNode(child, sensitiveRefs, sensitiveValues),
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

function escapeText(value: string): string {
  const singleLine = value.replace(/\s+/g, " ").trim();
  const clipped =
    singleLine.length > 300 ? `${singleLine.slice(0, 299)}…` : singleLine;
  return clipped.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function renderNode(node: SandboxBrowserA11yNode, depth: number): string[] {
  const indent = "  ".repeat(depth);
  const parts: string[] = [node.role];
  if (node.name) parts.push(`"${escapeText(node.name)}"`);
  for (const [key, value] of Object.entries(node.states)) {
    if (value === false) continue;
    if (value === true) parts.push(key);
    else parts.push(`${key}=${value}`);
  }
  if (node.ref) parts.push(`[ref=${node.ref}]`);
  let line = `${indent}- ${parts.join(" ")}`;
  if (node.role === "text") {
    line = `${indent}- text: ${escapeText(node.value ?? "")}`;
  } else if (node.value !== null && node.value.length > 0) {
    line += `: ${escapeText(node.value)}`;
  }
  if (node.children.length > 0) line += ":";
  const lines = [line];
  for (const child of node.children) {
    lines.push(...renderNode(child, depth + 1));
  }
  return lines;
}

export function renderAccessibilityTree(
  nodes: readonly SandboxBrowserA11yNode[],
): string {
  return nodes.flatMap((node) => renderNode(node, 0)).join("\n");
}

export async function captureAccessibilitySnapshot(
  page: Page,
  options: { maxChars: number; sensitiveValues?: Set<string> } = {
    maxChars: 20_000,
  },
): Promise<{ snapshot: SandboxBrowserA11ySnapshot; sensitiveValues: Set<string> }> {
  const snapshotFn = (
    page as unknown as {
      ariaSnapshotJSON?: (options?: {
        mode?: "ai" | "default";
      }) => Promise<unknown>;
    }
  ).ariaSnapshotJSON;
  const rawUnknown =
    typeof snapshotFn === "function"
      ? await snapshotFn.call(page, { mode: "ai" }).catch(() => [])
      : [];
  const rawNodes = Array.isArray(rawUnknown) ? rawUnknown : [];
  const collected = await collectSensitiveRefs(page, rawNodes);
  const sensitiveValues = options.sensitiveValues ?? new Set<string>();
  for (const value of collected.values) sensitiveValues.add(value);
  const nodes = rawNodes.map((node) =>
    normalizeNode(node, collected.refs, sensitiveValues),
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
