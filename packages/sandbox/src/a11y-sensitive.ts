import type { Page } from "playwright-core";

export const REDACTED_VALUE = "[redacted]";

export const SENSITIVE_FIELD_SELECTOR =
  'input[type="password"], input[autocomplete*="password"], input[autocomplete="one-time-code"], [type="password"], [autocomplete*="password"], [autocomplete="one-time-code"], [data-muse-sensitive], [data-sensitive]';

export interface EvalElement {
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

export interface EvalRoot {
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
  getElementById?: (id: string) => unknown;
  querySelector?: (selector: string) => unknown;
  children?: ArrayLike<unknown>;
  body?: unknown;
  documentElement?: unknown;
}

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
export async function collectSensitivePageInfo(page: Page): Promise<SensitivePageInfo> {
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

