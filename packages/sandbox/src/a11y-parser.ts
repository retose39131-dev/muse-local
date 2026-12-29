import type { Page } from "playwright-core";
import { captureDomA11yNodes } from "./a11y-dom-capture.js";

export { renderAccessibilityTree } from "./a11y-render.js";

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
export function parseAriaSnapshotYaml(yaml: string): unknown[] {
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

export async function captureRawNodes(page: Page): Promise<unknown[]> {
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
