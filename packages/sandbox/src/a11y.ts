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
  'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], [type="password"], [autocomplete*="password"], [autocomplete="one-time-code"], [data-muse-sensitive], [data-sensitive]';

interface EvalElement {
  tagName?: string;
  id?: string;
  type?: string;
  value?: unknown;
  textContent?: string | null;
  labels?: ArrayLike<{ textContent?: string | null }>;
  shadowRoot?: EvalRoot | null;
  children?: ArrayLike<unknown>;
  parentElement?: EvalElement | null;
  previousElementSibling?: EvalElement | null;
  nextElementSibling?: EvalElement | null;
  getAttribute?: (name: string) => string | null;
  hasAttribute?: (name: string) => boolean;
  getRootNode?: () => unknown;
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
  querySelector?: (selector: string) => unknown;
  matches?: (selector: string) => boolean;
  getElementById?: (id: string) => unknown;
  disabled?: boolean;
  checked?: boolean;
  required?: boolean;
  selected?: boolean;
  multiple?: boolean;
  href?: string | null;
}

interface EvalRoot {
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
  getElementById?: (id: string) => unknown;
  querySelector?: (selector: string) => unknown;
  children?: ArrayLike<unknown>;
  body?: unknown;
  documentElement?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function normalizeIdentifier(value: string): string {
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
          document?: EvalRoot & {
            body?: unknown;
            documentElement?: unknown;
          };
        }
      ).document;
      if (!doc) return [];
      const MAX_SHADOW_DEPTH = 32;
      const SENSITIVE_SEMANTICS =
        /(?:password|passcode|passphrase|one[\s-]?time|otp|secret|token|verification\s*code|auth\s*code|\bpin\b|密码|验证码|一次性|令牌|密钥)/i;
      const FIELD_ROLES = new Set([
        "textbox",
        "searchbox",
        "combobox",
        "spinbutton",
      ]);
      const tagOf = (element: EvalElement): string =>
        (element.tagName ?? "").toLowerCase();
      const attrOf = (element: EvalElement, name: string): string | null =>
        element.getAttribute?.(name) ?? null;
      const addIdentifier = (
        list: string[],
        raw: string | null | undefined,
      ): void => {
        const value = raw?.trim();
        if (value) list.push(value);
      };
      const records: Array<{ element: EvalElement; root: EvalRoot }> = [];
      const rootByElement = new Map<EvalElement, EvalRoot>();
      const hostByRoot = new Map<EvalRoot, EvalElement>();
      const idsByRoot = new Map<EvalRoot, Map<string, EvalElement>>();
      const labelsByRoot = new Map<EvalRoot, Map<string, string[]>>();
      const visitedRoots = new Set<EvalRoot>();

      const walkRoot = (
        root: EvalRoot,
        depth: number,
        host: EvalElement | null,
      ): void => {
        if (!root || visitedRoots.has(root) || depth > MAX_SHADOW_DEPTH) return;
        visitedRoots.add(root);
        if (host) hostByRoot.set(root, host);
        const idMap = new Map<string, EvalElement>();
        const labelMap = new Map<string, string[]>();
        idsByRoot.set(root, idMap);
        labelsByRoot.set(root, labelMap);
        let nodes: EvalElement[] = [];
        try {
          nodes = Array.from(
            root.querySelectorAll?.("*") ?? [],
          ) as EvalElement[];
        } catch {
          nodes = [];
        }
        for (const element of nodes) {
          if (!element || typeof element !== "object") continue;
          records.push({ element, root });
          rootByElement.set(element, root);
          const id = element.id ?? attrOf(element, "id");
          if (id && !idMap.has(id)) idMap.set(id, element);
          if (tagOf(element) === "label") {
            const forId = attrOf(element, "for");
            const labelText = element.textContent?.trim() ?? "";
            if (forId && labelText) {
              const list = labelMap.get(forId) ?? [];
              list.push(labelText);
              labelMap.set(forId, list);
            }
          }
          const shadow = element.shadowRoot;
          if (shadow && typeof shadow.querySelectorAll === "function") {
            walkRoot(shadow, depth + 1, element);
          }
        }
      };
      walkRoot(doc, 0, null);

      const resolveReference = (
        root: EvalRoot,
        id: string,
      ): EvalElement | null => {
        const mapped = idsByRoot.get(root)?.get(id);
        if (mapped) return mapped;
        if (typeof root.getElementById === "function") {
          const found = root.getElementById(id);
          if (found && typeof found === "object") return found as EvalElement;
        }
        if (typeof root.querySelector === "function") {
          const escaped = id.replace(/["\\]/g, "\\$&");
          try {
            const found = root.querySelector(`[id="${escaped}"]`);
            if (found && typeof found === "object") return found as EvalElement;
          } catch {
            // Ignore malformed selector escapes.
          }
        }
        return null;
      };

      const collectIdentifiers = (
        element: EvalElement,
        root: EvalRoot,
      ): string[] => {
        const found: string[] = [];
        addIdentifier(found, attrOf(element, "aria-label"));
        addIdentifier(found, attrOf(element, "placeholder"));
        addIdentifier(found, attrOf(element, "name"));
        addIdentifier(found, element.id);
        addIdentifier(found, attrOf(element, "id"));
        addIdentifier(found, attrOf(element, "title"));
        const labelledBy = attrOf(element, "aria-labelledby");
        if (labelledBy) {
          for (const refId of labelledBy.split(/\s+/)) {
            if (!refId) continue;
            const referenced = resolveReference(root, refId);
            if (!referenced) continue;
            addIdentifier(found, referenced.textContent);
            addIdentifier(found, attrOf(referenced, "aria-label"));
            addIdentifier(found, referenced.id ?? attrOf(referenced, "id"));
          }
        }
        if (element.labels) {
          for (const label of Array.from(element.labels)) {
            addIdentifier(found, label.textContent);
          }
        }
        const elementId = element.id ?? attrOf(element, "id");
        if (elementId) {
          const forLabels = labelsByRoot.get(root)?.get(elementId);
          if (forLabels) {
            for (const text of forLabels) addIdentifier(found, text);
          }
        }
        const parent = element.parentElement;
        if (parent) {
          if (tagOf(parent) === "label") {
            addIdentifier(found, parent.textContent);
          }
          addIdentifier(found, attrOf(parent, "aria-label"));
        }
        const previous = element.previousElementSibling;
        if (previous) {
          const text = previous.textContent?.trim() ?? "";
          if (tagOf(previous) === "label") {
            const prevFor = attrOf(previous, "for");
            const ownId = element.id ?? attrOf(element, "id");
            if (!prevFor || !ownId || prevFor === ownId) {
              addIdentifier(found, text);
            }
          } else if (text && text.length <= 120) {
            addIdentifier(found, text);
          }
        }
        return found;
      };

      const isExplicitSensitive = (element: EvalElement): boolean => {
        try {
          if (element.matches?.(selector)) return true;
        } catch {
          // Fall through to attribute checks.
        }
        const type = (
          attrOf(element, "type") ??
          element.type ??
          ""
        ).toLowerCase();
        if (type === "password") return true;
        const autocomplete = (
          attrOf(element, "autocomplete") ?? ""
        ).toLowerCase();
        if (
          autocomplete.includes("password") ||
          autocomplete === "one-time-code"
        ) {
          return true;
        }
        if (element.hasAttribute?.("data-muse-sensitive")) return true;
        if (element.hasAttribute?.("data-sensitive")) return true;
        return false;
      };

      const isFieldLike = (element: EvalElement): boolean => {
        const tag = tagOf(element);
        if (tag === "input" || tag === "textarea" || tag === "select") {
          return true;
        }
        const role = (attrOf(element, "role") ?? "").toLowerCase();
        if (FIELD_ROLES.has(role)) return true;
        if (tag === "button" || tag === "a") return false;
        if (attrOf(element, "contenteditable") !== null) return true;
        if (tag.includes("-")) {
          if (
            element.shadowRoot ||
            attrOf(element, "autocomplete") !== null ||
            attrOf(element, "type") !== null ||
            attrOf(element, "name") !== null ||
            attrOf(element, "placeholder") !== null ||
            attrOf(element, "aria-labelledby") !== null ||
            typeof element.value === "string"
          ) {
            return true;
          }
        }
        return false;
      };

      const prepared = records.map(({ element, root }) => {
        const explicit = isExplicitSensitive(element);
        const fieldLike = isFieldLike(element);
        const identifiers =
          fieldLike || explicit ? collectIdentifiers(element, root) : [];
        const sensitive =
          explicit ||
          (fieldLike &&
            identifiers.some((identifier) =>
              SENSITIVE_SEMANTICS.test(identifier),
            ));
        return { element, root, fieldLike, identifiers, sensitive };
      });
      const sensitiveElements = new Set<EvalElement>();
      for (const item of prepared) {
        if (item.sensitive) sensitiveElements.add(item.element);
      }
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of prepared) {
          if (sensitiveElements.has(item.element)) continue;
          let root = item.root;
          let depth = 0;
          while (depth < MAX_SHADOW_DEPTH) {
            const host = hostByRoot.get(root);
            if (!host) break;
            if (sensitiveElements.has(host)) {
              sensitiveElements.add(item.element);
              changed = true;
              break;
            }
            const hostRoot = rootByElement.get(host);
            if (!hostRoot || hostRoot === root) break;
            root = hostRoot;
            depth += 1;
          }
        }
      }
      const output: Array<{ identifiers: string[]; value: string }> = [];
      for (const item of prepared) {
        if (!sensitiveElements.has(item.element)) continue;
        const rawValue =
          typeof item.element.value === "string"
            ? item.element.value
            : (attrOf(item.element, "value") ?? "");
        const value =
          rawValue.length > 0
            ? rawValue
            : (item.element.textContent?.trim() ?? "");
        output.push({ identifiers: item.identifiers, value });
      }
      return output;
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
      const identifier = normalizeIdentifier(asString(raw) ?? "");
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
