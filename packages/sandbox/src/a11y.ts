import type { Page } from "playwright-core";
import {
  SANDBOX_BROWSER_A11Y_STATE_KEYS,
  type SandboxBrowserA11yNode,
  type SandboxBrowserA11ySnapshot,
  type SandboxBrowserA11yStateKey,
  type SandboxBrowserA11yStateValue,
} from "@muse/shared";

const REDACTED_VALUE = "[redacted]";

const SENSITIVE_FIELD_SELECTOR =
  'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], [data-muse-sensitive]';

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

interface SensitivePageInfo {
  values: Set<string>;
  identifiers: Set<string>;
}

/**
 * Collects every sensitive input field (password, autocomplete password/OTP
 * or explicitly marked) together with its identifiers and plaintext value in a
 * single page evaluate round trip.
 */
async function collectSensitivePageInfo(page: Page): Promise<SensitivePageInfo> {
  const values = new Set<string>();
  const identifiers = new Set<string>();
  let result: unknown;
  try {
    result = await page.evaluate((selector) => {
      const doc = (
        globalThis as unknown as {
          document?: {
            querySelectorAll: (selector: string) => ArrayLike<unknown>;
          };
        }
      ).document;
      if (!doc) return [];
      const nodes = Array.from(doc.querySelectorAll(selector));
      return nodes.map((node) => {
        const element = node as {
          id?: string;
          value?: unknown;
          textContent?: string | null;
          labels?: ArrayLike<{ textContent?: string | null }>;
          getAttribute?: (name: string) => string | null;
        };
        const found: string[] = [];
        const add = (raw: string | null | undefined) => {
          const trimmed = raw?.trim();
          if (trimmed) found.push(trimmed);
        };
        add(element.getAttribute?.("aria-label"));
        add(element.getAttribute?.("placeholder"));
        add(element.getAttribute?.("name"));
        add(element.id);
        const labels = element.labels;
        if (labels) {
          for (const label of Array.from(labels)) add(label.textContent);
        }
        const rawValue = typeof element.value === "string" ? element.value : "";
        const value =
          rawValue.length > 0 ? rawValue : (element.textContent?.trim() ?? "");
        return { identifiers: found, value };
      });
    }, SENSITIVE_FIELD_SELECTOR);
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
      const identifier = asString(raw)?.trim().toLowerCase();
      if (identifier) identifiers.add(identifier);
    }
  }
  return { values, identifiers };
}

function parseQuotedAt(
  input: string,
  start: number,
): { value: string; end: number } | null {
  if (input[start] !== '"') return null;
  let index = start + 1;
  let escaped = false;
  while (index < input.length) {
    const char = input[index];
    if (escaped) {
      escaped = false;
    } else if (char === "\\") {
      escaped = true;
    } else if (char === '"') {
      const literal = input.slice(start, index + 1);
      let value: string;
      try {
        value = JSON.parse(literal) as string;
      } catch {
        value = literal
          .slice(1, -1)
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\t/g, "\t")
          .replace(/\\(["\\])/g, "$1");
      }
      return { value, end: index + 1 };
    }
    index += 1;
  }
  return null;
}

function parseNodeAttributes(
  target: Record<string, unknown>,
  raw: string,
): void {
  const pattern = /([A-Za-z0-9_-]+)(?:=("[^"]*"|'[^']*'|[^\s]+))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const key = match[1];
    if (!key) continue;
    const rawValue = match[2];
    if (rawValue === undefined) {
      target[key] = true;
      continue;
    }
    let value: string;
    if (rawValue.startsWith('"')) {
      try {
        value = JSON.parse(rawValue) as string;
      } catch {
        value = rawValue.slice(1, -1);
      }
    } else if (rawValue.startsWith("'")) {
      value = rawValue.slice(1, -1);
    } else {
      value = rawValue;
    }
    if (key === "ref") {
      target.ref = value;
    } else if (value === "true") {
      target[key] = true;
    } else if (value === "false") {
      target[key] = false;
    } else if (/^-?\d+$/.test(value)) {
      target[key] = Number(value);
    } else {
      target[key] = value;
    }
  }
}

function parseAriaSnapshotLine(content: string): Record<string, unknown> | null {
  const roleMatch = /^([A-Za-z0-9_-]+)/.exec(content);
  if (!roleMatch?.[1]) return null;
  const node: Record<string, unknown> = { role: roleMatch[1] };
  let index = roleMatch[0].length;
  while (index < content.length) {
    while (content[index] === " ") index += 1;
    if (index >= content.length) break;
    const char = content[index];
    if (char === '"') {
      const quoted = parseQuotedAt(content, index);
      if (!quoted) break;
      node.name = quoted.value;
      index = quoted.end;
      continue;
    }
    if (char === "[") {
      const closing = content.indexOf("]", index + 1);
      if (closing === -1) break;
      parseNodeAttributes(node, content.slice(index + 1, closing));
      index = closing + 1;
      continue;
    }
    if (char === ":") {
      const rest = content.slice(index + 1).trim();
      if (rest.length > 0) {
        if (rest.startsWith('"')) {
          const quoted = parseQuotedAt(rest, 0);
          node.text = quoted ? quoted.value : rest;
        } else {
          node.text = rest;
        }
      }
      break;
    }
    index += 1;
  }
  return node;
}

/**
 * Parses Playwright's public ariaSnapshot() YAML-style output into the raw
 * node shape produced by ariaSnapshotJSON().
 */
function parseAriaSnapshotYaml(yaml: string): unknown[] {
  const roots: Record<string, unknown>[] = [];
  const stack: Array<{ indent: number; node: Record<string, unknown> }> = [];
  for (const rawLine of yaml.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const content = rawLine.trimStart();
    if (!content.startsWith("- ")) continue;
    const node = parseAriaSnapshotLine(content.slice(2));
    if (!node) continue;
    const children: unknown[] = [];
    node.children = children;
    while (stack.length > 0 && indent <= stack[stack.length - 1]!.indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1]?.node;
    if (parent) {
      (parent.children as unknown[]).push(node);
    } else {
      roots.push(node);
    }
    stack.push({ indent, node });
  }
  return roots;
}

async function captureRawNodesFromPublicSnapshot(
  page: Page,
): Promise<unknown[]> {
  try {
    const locator = page.locator(":root") as unknown as {
      ariaSnapshot?: (options?: {
        mode?: "ai" | "default";
      }) => Promise<string>;
    };
    if (typeof locator.ariaSnapshot !== "function") return [];
    const yaml = await locator.ariaSnapshot({ mode: "ai" });
    if (typeof yaml !== "string" || yaml.trim().length === 0) return [];
    return parseAriaSnapshotYaml(yaml);
  } catch {
    return [];
  }
}

async function captureDomA11yNodes(page: Page): Promise<unknown[]> {
  try {
    const result = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document?: {
            body?: unknown;
            documentElement?: unknown;
          };
        }
      ).document;
      const root = doc?.body ?? doc?.documentElement;
      if (!doc || !root) return [];
      const elementOf = (node: unknown) =>
        node as {
          tagName?: string;
          type?: string;
          href?: string | null;
          value?: unknown;
          textContent?: string | null;
          children?: ArrayLike<unknown>;
          getAttribute?: (name: string) => string | null;
          labels?: ArrayLike<{ textContent?: string | null }>;
          disabled?: boolean;
          checked?: boolean;
          required?: boolean;
          selected?: boolean;
          multiple?: boolean;
        };
      const roleFor = (element: ReturnType<typeof elementOf>): string | null => {
        const tag = element.tagName?.toLowerCase() ?? "";
        if (tag === "button") return "button";
        if (/^h[1-6]$/.test(tag)) return "heading";
        if (tag === "a" && element.href) return "link";
        if (tag === "textarea") return "textbox";
        if (tag === "select") return "combobox";
        if (tag === "input") {
          const type = String(element.type ?? "").toLowerCase();
          if (type === "checkbox") return "checkbox";
          if (type === "radio") return "radio";
          if (type === "button" || type === "submit" || type === "reset") {
            return "button";
          }
          if (type !== "hidden") return "textbox";
        }
        if (element.getAttribute?.("role")) {
          return element.getAttribute("role");
        }
        return null;
      };
      const walk = (
        rawNode: unknown,
      ): Record<string, unknown> | null => {
        const element = elementOf(rawNode);
        const tag = element.tagName?.toLowerCase() ?? "";
        if (["script", "style", "noscript", "head"].includes(tag)) return null;
        const children: Record<string, unknown>[] = [];
        const rawChildren = element.children;
        if (rawChildren) {
          for (const child of Array.from(rawChildren)) {
            const normalized = walk(child);
            if (normalized) children.push(normalized);
          }
        }
        const role = roleFor(element);
        const label = element.labels
          ? Array.from(element.labels)
              .map((item) => item.textContent?.trim() ?? "")
              .find(Boolean)
          : null;
        const name =
          element.getAttribute?.("aria-label")?.trim() ||
          label ||
          (role && ["button", "link", "heading", "checkbox", "radio"].includes(role)
            ? element.textContent?.trim()
            : null) ||
          null;
        if (!role) {
          const text = element.textContent?.trim() ?? "";
          if (children.length > 0) {
            return {
              role: "generic",
              ...(name ? { name } : {}),
              children,
            };
          }
          if (!text) return null;
          return { role: "text", text };
        }
        const rawValue =
          typeof element.value === "string" ? element.value : null;
        const node: Record<string, unknown> = { role };
        if (name) node.name = name;
        if (rawValue !== null && rawValue.length > 0) node.text = rawValue;
        if (element.disabled) node.disabled = true;
        if (element.checked) node.checked = true;
        if (element.required) node.required = true;
        if (element.selected) node.selected = true;
        if (element.getAttribute?.("aria-pressed") === "true") {
          node.pressed = true;
        }
        node.children = children;
        return node;
      };
      const tree = walk(root);
      return tree ? [tree] : [];
    });
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

async function captureRawNodes(page: Page): Promise<unknown[]> {
  const snapshotFn = (
    page as unknown as {
      ariaSnapshotJSON?: (options?: {
        mode?: "ai" | "default";
      }) => Promise<unknown>;
    }
  ).ariaSnapshotJSON;
  if (typeof snapshotFn === "function") {
    try {
      const raw = await snapshotFn.call(page, { mode: "ai" });
      if (Array.isArray(raw) && raw.length > 0) return raw;
    } catch {
      // Fall back to Playwright's public aria snapshot API below.
    }
  }
  const fromPublicSnapshot = await captureRawNodesFromPublicSnapshot(page);
  if (fromPublicSnapshot.length > 0) return fromPublicSnapshot;
  return captureDomA11yNodes(page);
}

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
    info.identifiers.has(rawName.trim().toLowerCase())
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
  const sensitive = nodeIsSensitive(record, sensitiveInfo);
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
