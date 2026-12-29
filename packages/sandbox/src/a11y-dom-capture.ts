import type { Page } from "playwright-core";
import type { EvalElement, EvalRoot } from "./a11y-sensitive.js";

/**
 * Walks the live DOM (including open Shadow DOM roots) inside page.evaluate
 * when Playwright's ariaSnapshot APIs are unavailable or return empty output.
 */
export async function captureDomA11yNodes(page: Page): Promise<unknown[]> {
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
