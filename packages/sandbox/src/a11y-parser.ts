import type { Page } from "playwright-core";
import type { SandboxBrowserA11yNode } from "@muse/shared";
import type { EvalElement, EvalRoot } from "./a11y-sensitive.js";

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

async function captureDomA11yNodes(page: Page): Promise<unknown[]> {
  try {
    const result = await page.evaluate(() => {
      const doc = (
        globalThis as unknown as {
          document?: EvalRoot & {
            body?: unknown;
            documentElement?: unknown;
          };
        }
      ).document;
      const root = doc?.body ?? doc?.documentElement;
      if (!doc || !root) return [];
      const elementOf = (node: unknown) => node as EvalElement;
      const resolveLabelledByText = (element: EvalElement): string => {
        const raw = element.getAttribute?.("aria-labelledby");
        if (!raw) return "";
        let scope: EvalRoot | null = null;
        try {
          const candidate = element.getRootNode?.();
          if (candidate && typeof candidate === "object") {
            scope = candidate as EvalRoot;
          }
        } catch {
          scope = null;
        }
        if (!scope) scope = doc;
        const texts: string[] = [];
        for (const id of raw.split(/\s+/)) {
          if (!id) continue;
          let node: EvalElement | null = null;
          if (typeof scope.getElementById === "function") {
            const found = scope.getElementById(id);
            if (found && typeof found === "object") {
              node = found as EvalElement;
            }
          }
          if (!node && typeof scope.querySelector === "function") {
            const escaped = id.replace(/["\\]/g, "\\$&");
            try {
              const found = scope.querySelector(`[id="${escaped}"]`);
              if (found && typeof found === "object") {
                node = found as EvalElement;
              }
            } catch {
              // Ignore malformed selector escapes.
            }
          }
          const text = node?.textContent?.trim();
          if (text) texts.push(text);
        }
        return texts.join(" ");
      };
      const roleFor = (element: EvalElement): string | null => {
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
        depth = 0,
      ): Record<string, unknown> | null => {
        if (depth > 64) return null;
        const element = elementOf(rawNode);
        const tag = element.tagName?.toLowerCase() ?? "";
        if (["script", "style", "noscript", "head"].includes(tag)) return null;
        const children: Record<string, unknown>[] = [];
        const appendChildren = (list: ArrayLike<unknown> | undefined) => {
          if (!list) return;
          for (const child of Array.from(list)) {
            const normalized = walk(child, depth + 1);
            if (normalized) children.push(normalized);
          }
        };
        if (element.shadowRoot) {
          if (element.shadowRoot.children) {
            appendChildren(element.shadowRoot.children);
          } else if (
            typeof element.shadowRoot.querySelectorAll === "function"
          ) {
            appendChildren(element.shadowRoot.querySelectorAll("*"));
          }
        }
        appendChildren(element.children);
        const role = roleFor(element);
        const label = element.labels
          ? Array.from(element.labels)
              .map((item) => item.textContent?.trim() ?? "")
              .find(Boolean)
          : null;
        const labelledBy = resolveLabelledByText(element);
        const placeholder =
          element.getAttribute?.("placeholder")?.trim() || null;
        const name =
          element.getAttribute?.("aria-label")?.trim() ||
          labelledBy ||
          label ||
          placeholder ||
          (role &&
          ["button", "link", "heading", "checkbox", "radio"].includes(role)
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
          typeof element.value === "string"
            ? element.value
            : (element.getAttribute?.("value") ?? null);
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
