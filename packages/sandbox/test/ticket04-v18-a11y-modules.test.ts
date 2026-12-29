import type { Page } from "playwright-core";
import { afterEach, describe, expect, it } from "vitest";
import { captureDomA11yNodes } from "../src/a11y-dom-capture.js";
import { captureRawNodes, parseAriaSnapshotYaml } from "../src/a11y-parser.js";
import { renderAccessibilityTree } from "../src/a11y-render.js";
import { evaluateSensitivePageFields } from "../src/a11y-sensitive-eval.js";
import {
  SENSITIVE_FIELD_SELECTOR,
  collectSensitivePageInfo,
  maskSensitiveValues,
} from "../src/a11y-sensitive.js";

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "document",
);

function setGlobalDocument(doc: unknown): void {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: doc,
  });
}

afterEach(() => {
  if (originalDocumentDescriptor) {
    Object.defineProperty(globalThis, "document", originalDocumentDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>).document;
  }
});

interface FakeEl {
  tagName?: string;
  id?: string;
  type?: string;
  value?: unknown;
  textContent?: string | null;
  href?: string | null;
  disabled?: boolean;
  checked?: boolean;
  required?: boolean;
  selected?: boolean;
  labels?: Array<{ textContent?: string | null }>;
  shadowRoot?: {
    children?: FakeEl[];
    querySelectorAll?: (selector: string) => FakeEl[];
  } | null;
  children?: FakeEl[];
  attrs?: Record<string, string>;
  root?: FakeDoc;
  getAttribute?: (name: string) => string | null;
  getRootNode?: () => unknown;
}

interface FakeDoc {
  body?: FakeEl;
  documentElement?: FakeEl;
  getElementById?: (id: string) => FakeEl | null;
  querySelector?: (selector: string) => FakeEl | null;
}

function makeEl(spec: FakeEl): FakeEl {
  const attrs = spec.attrs ?? {};
  return {
    ...spec,
    getAttribute:
      spec.getAttribute ??
      ((name: string) => (name in attrs ? (attrs[name] ?? null) : null)),
    getRootNode:
      spec.getRootNode ?? (() => spec.root ?? globalThis.document ?? null),
  };
}

describe("Ticket 04 v18 Sandbox a11y-parser decomposition", () => {
  it("parses ariaSnapshot YAML escapes, attribute types, refs, indentation and ignores blank/non-item lines", () => {
    const yaml = [
      "",
      "not a yaml item",
      '- heading "Section\\nTitle \\"One\\"" [level=2] [expanded=false] [disabled] [ref=e1]:',
      '  - textbox "Email" [placeholder=\'you@example.com\'] [aria-label="User ID"] [ref=e2]: "a\\tb"',
      "  - option [selected=true] [data-count=-3]: choice",
      '- button "OK"',
      "- ",
    ].join("\n");

    expect(parseAriaSnapshotYaml(yaml)).toEqual([
      {
        role: "heading",
        name: 'Section\nTitle "One"',
        level: 2,
        expanded: false,
        disabled: true,
        ref: "e1",
        children: [
          {
            role: "textbox",
            name: "Email",
            placeholder: "you@example.com",
            "aria-label": "User ID",
            ref: "e2",
            text: "a\tb",
            children: [],
          },
          {
            role: "option",
            selected: true,
            "data-count": -3,
            text: "choice",
            children: [],
          },
        ],
      },
      {
        role: "button",
        name: "OK",
        children: [],
      },
    ]);
  });

  it("captures DOM fallback nodes including controls, aria-labelledby, Shadow DOM and ignores non-visual tags", async () => {
    const byId = new Map<string, FakeEl>();
    const doc: FakeDoc = {
      getElementById: (id) => byId.get(id) ?? null,
    };
    const qsDoc: FakeDoc = {
      querySelector: (selector) => {
        const match = /^\[id="(.+)"\]$/.exec(selector);
        return match?.[1] ? (byId.get(match[1].replace(/\\(["\\])/g, "$1")) ?? null) : null;
      },
    };
    const qsLabel = makeEl({
      tagName: "span",
      id: "lbl-qs",
      textContent: "Notes label",
      root: qsDoc,
    });
    const shadowLabel = makeEl({
      tagName: "span",
      id: "lbl-shadow",
      textContent: "Shadow field",
      root: doc,
    });
    byId.set("lbl-qs", qsLabel);
    byId.set("lbl-shadow", shadowLabel);

    const shadowInput = makeEl({
      tagName: "input",
      type: "text",
      value: "shadow-val",
      attrs: { "aria-labelledby": "lbl-shadow" },
      root: doc,
    });
    const host = makeEl({
      tagName: "custom-host",
      shadowRoot: {
        children: [shadowLabel, shadowInput],
      },
    });
    const body = makeEl({
      tagName: "body",
      children: [
        makeEl({ tagName: "script", textContent: "alert(1)" }),
        makeEl({ tagName: "style", textContent: "body{}" }),
        makeEl({ tagName: "noscript", textContent: "no js" }),
        makeEl({ tagName: "head", textContent: "meta" }),
        makeEl({ tagName: "h2", textContent: "Form" }),
        makeEl({ tagName: "a", href: "https://example.com", textContent: "Docs" }),
        makeEl({
          tagName: "textarea",
          value: "hello",
          attrs: { "aria-labelledby": "lbl-qs" },
          root: qsDoc,
        }),
        makeEl({ tagName: "select", attrs: { "aria-label": "Country" } }),
        makeEl({
          tagName: "input",
          type: "checkbox",
          checked: true,
          labels: [{ textContent: "Accept" }],
        }),
        makeEl({
          tagName: "input",
          type: "radio",
          selected: true,
          attrs: { "aria-label": "Plan A" },
        }),
        makeEl({
          tagName: "input",
          type: "submit",
          value: "Send",
          attrs: { "aria-label": "Submit form" },
        }),
        makeEl({ tagName: "input", type: "hidden", value: "skip-me" }),
        makeEl({
          tagName: "input",
          type: "text",
          required: true,
          attrs: { placeholder: "City" },
        }),
        makeEl({
          tagName: "button",
          textContent: "Toggle",
          disabled: true,
          attrs: { "aria-pressed": "true" },
        }),
        makeEl({
          tagName: "div",
          attrs: { role: "status" },
          textContent: "Ready",
        }),
        qsLabel,
        host,
      ],
    });
    doc.body = body;
    setGlobalDocument(doc);

    const page = {
      evaluate: async (fn: () => unknown) => fn(),
    } as unknown as Page;

    const nodes = (await captureDomA11yNodes(page)) as Array<
      Record<string, unknown>
    >;
    expect(nodes).toHaveLength(1);
    const children = (nodes[0]?.children ?? []) as Array<
      Record<string, unknown>
    >;
    expect(children).toEqual(
      expect.arrayContaining([
        { role: "heading", name: "Form", children: [] },
        { role: "link", name: "Docs", children: [] },
        { role: "textbox", name: "Notes label", text: "hello", children: [] },
        { role: "combobox", name: "Country", children: [] },
        { role: "checkbox", name: "Accept", checked: true, children: [] },
        { role: "radio", name: "Plan A", selected: true, children: [] },
        { role: "button", name: "Submit form", text: "Send", children: [] },
        { role: "textbox", name: "City", required: true, children: [] },
        {
          role: "button",
          name: "Toggle",
          disabled: true,
          pressed: true,
          children: [],
        },
        { role: "status", children: [] },
        {
          role: "generic",
          children: [
            { role: "text", text: "Shadow field" },
            {
              role: "textbox",
              name: "Shadow field",
              text: "shadow-val",
              children: [],
            },
          ],
        },
      ]),
    );
    expect(JSON.stringify(nodes)).not.toContain("alert(1)");
    expect(JSON.stringify(nodes)).not.toContain("skip-me");

    const failing = {
      evaluate: async () => {
        throw new Error("boom");
      },
    } as unknown as Page;
    expect(await captureDomA11yNodes(failing)).toEqual([]);

    const nonArray = {
      evaluate: async () => "bad",
    } as unknown as Page;
    expect(await captureDomA11yNodes(nonArray)).toEqual([]);
  });

  it("renders accessibility tree with indentation, skipped false states, escaped quotes/backslashes and 300-char clipping", () => {
    const longValue = `start\\${"x".repeat(320)}`;
    const rendered = renderAccessibilityTree([
      {
        role: "group",
        name: 'Box "A" \\ B',
        value: null,
        ref: "e1",
        states: { expanded: true, disabled: false, level: 2 },
        children: [
          {
            role: "text",
            name: null,
            value: longValue,
            ref: null,
            states: {},
            children: [],
          },
          {
            role: "textbox",
            name: "Field",
            value: "v1",
            ref: "e2",
            states: {},
            children: [],
          },
        ],
      },
    ]);

    const lines = rendered.split("\n");
    expect(lines[0]).toBe('- group "Box \\"A\\" \\\\ B" expanded level=2 [ref=e1]:');
    expect(lines[1]?.startsWith("  - text: start\\\\")).toBe(true);
    expect(lines[1]?.endsWith("…")).toBe(true);
    // "start" (5) + "\\" (2 escaped) + 293 x's = 299 raw chars + "…"
    expect(lines[1]).toBe(`  - text: start\\\\${"x".repeat(293)}…`);
    expect(lines[2]).toBe('  - textbox "Field" [ref=e2]: v1');
  });

  it("falls back through ariaSnapshotJSON -> public ariaSnapshot -> DOM capture", async () => {
    const directPage = {
      ariaSnapshotJSON: async () => [{ role: "button", name: "Primary" }],
      locator: () => {
        throw new Error("should not call locator");
      },
      evaluate: async () => {
        throw new Error("should not call evaluate");
      },
    } as unknown as Page;
    expect(await captureRawNodes(directPage)).toEqual([
      { role: "button", name: "Primary" },
    ]);

    const yamlFallbackPage = {
      ariaSnapshotJSON: async () => {
        throw new Error("unsupported");
      },
      locator: () => ({
        ariaSnapshot: async () => '- button "From YAML" [ref=e9]',
      }),
      evaluate: async () => {
        throw new Error("should not call evaluate");
      },
    } as unknown as Page;
    expect(await captureRawNodes(yamlFallbackPage)).toEqual([
      { role: "button", name: "From YAML", ref: "e9", children: [] },
    ]);

    setGlobalDocument({
      body: makeEl({
        tagName: "body",
        children: [makeEl({ tagName: "button", textContent: "From DOM" })],
      }),
    });
    const domFallbackPage = {
      ariaSnapshotJSON: async () => [],
      locator: () => ({
        ariaSnapshot: async () => "   ",
      }),
      evaluate: async (fn: () => unknown) => fn(),
    } as unknown as Page;
    expect(await captureRawNodes(domFallbackPage)).toEqual([
      {
        role: "generic",
        children: [{ role: "button", name: "From DOM", children: [] }],
      },
    ]);
  });
});

describe("Ticket 04 v18 Sandbox a11y-sensitive decomposition", () => {
  interface SensitiveEl {
    tagName?: string;
    id?: string;
    type?: string;
    value?: unknown;
    textContent?: string | null;
    parentElement?: SensitiveEl | null;
    previousElementSibling?: SensitiveEl | null;
    labels?: Array<{ textContent?: string | null }>;
    shadowRoot?: {
      querySelectorAll: (selector: string) => SensitiveEl[];
    } | null;
    attrs?: Record<string, string>;
    getAttribute?: (name: string) => string | null;
    hasAttribute?: (name: string) => boolean;
    matches?: (selector: string) => boolean;
  }

  function makeSensitiveEl(spec: SensitiveEl): SensitiveEl {
    const attrs = spec.attrs ?? {};
    return {
      ...spec,
      getAttribute:
        spec.getAttribute ??
        ((name: string) => (name in attrs ? (attrs[name] ?? null) : null)),
      hasAttribute: spec.hasAttribute ?? ((name: string) => name in attrs),
      matches:
        spec.matches ??
        ((selector: string) =>
          selector.includes('data-muse-sensitive') &&
          "data-muse-sensitive" in attrs),
    };
  }

  it("collects explicit, semantic (zh/en) and Shadow DOM sensitive fields while ignoring ordinary fields", () => {
    const pw = makeSensitiveEl({
      tagName: "input",
      id: "pw",
      type: "password",
      value: "pw-secret",
      attrs: { type: "password", name: "password" },
    });
    const otp = makeSensitiveEl({
      tagName: "input",
      id: "otp",
      value: "654321",
      attrs: { autocomplete: "one-time-code", "aria-label": "Login OTP" },
    });
    const customMarked = makeSensitiveEl({
      tagName: "div",
      id: "recovery",
      textContent: "recovery-words",
      attrs: { "data-muse-sensitive": "", role: "textbox" },
    });
    const attrMarked = makeSensitiveEl({
      tagName: "input",
      id: "pin-box",
      value: "9988",
      attrs: { "data-sensitive": "true" },
      matches: () => false,
    });
    const zhLabel = makeSensitiveEl({
      tagName: "label",
      textContent: "验证码",
      attrs: { for: "zh-code" },
    });
    const zhInput = makeSensitiveEl({
      tagName: "input",
      id: "zh-code",
      value: "112233",
    });
    const wrappingLabel = makeSensitiveEl({
      tagName: "label",
      textContent: "API token",
    });
    const wrappedInput = makeSensitiveEl({
      tagName: "input",
      id: "api-tok",
      value: "tok-xyz",
      parentElement: wrappingLabel,
    });
    const prevHeading = makeSensitiveEl({
      tagName: "span",
      textContent: "Secret key",
    });
    const prevInput = makeSensitiveEl({
      tagName: "input",
      id: "prev-sec",
      value: "prev-secret",
      previousElementSibling: prevHeading,
    });
    const emailInput = makeSensitiveEl({
      tagName: "input",
      id: "email",
      type: "email",
      value: "owner@example.com",
      attrs: { "aria-label": "Email address", type: "email" },
    });
    const shadowInner = makeSensitiveEl({
      tagName: "input",
      id: "inner-secret",
      value: "shadow-propagated",
    });
    const sensitiveHost = makeSensitiveEl({
      tagName: "muse-secret-host",
      attrs: { "data-muse-sensitive": "1" },
      shadowRoot: {
        querySelectorAll: () => [shadowInner],
      },
    });
    const nestedLabel = makeSensitiveEl({
      tagName: "span",
      id: "nested-lbl",
      textContent: "Passphrase",
    });
    const nestedInput = makeSensitiveEl({
      tagName: "input",
      id: "nested-input",
      value: "nested-phrase",
      attrs: { "aria-labelledby": "nested-lbl" },
    });
    const plainHost = makeSensitiveEl({
      tagName: "muse-panel",
      shadowRoot: {
        querySelectorAll: () => [nestedLabel, nestedInput],
      },
    });

    const docNodes = [
      pw,
      otp,
      customMarked,
      attrMarked,
      zhLabel,
      zhInput,
      wrappingLabel,
      wrappedInput,
      prevHeading,
      prevInput,
      emailInput,
      sensitiveHost,
      plainHost,
    ];
    setGlobalDocument({
      querySelectorAll: () => docNodes,
      getElementById: (id: string) =>
        docNodes.find((node) => node.id === id) ?? null,
    });

    const entries = evaluateSensitivePageFields(SENSITIVE_FIELD_SELECTOR);
    const values = entries.map((entry) => entry.value);
    expect(values).toEqual(
      expect.arrayContaining([
        "pw-secret",
        "654321",
        "recovery-words",
        "9988",
        "112233",
        "tok-xyz",
        "prev-secret",
        "shadow-propagated",
        "nested-phrase",
      ]),
    );
    expect(values).not.toContain("owner@example.com");
    expect(
      entries.some((entry) => entry.identifiers.includes("验证码")),
    ).toBe(true);
    expect(
      entries.some((entry) => entry.identifiers.includes("Passphrase")),
    ).toBe(true);
  });

  it("passes evaluateSensitivePageFields and SENSITIVE_FIELD_SELECTOR through collectSensitivePageInfo and masks secrets longest-first", async () => {
    let seenFn: unknown;
    let seenSelector = "";
    const page = {
      async evaluate(fn: unknown, selector: string) {
        seenFn = fn;
        seenSelector = selector;
        return [
          { identifiers: ["  API   Token ", "api token", ""], value: "tok" },
          { identifiers: ["Password"], value: "tok-longer" },
          { identifiers: ["OTP"], value: "" },
        ];
      },
    } as unknown as Page;

    const info = await collectSensitivePageInfo(page);
    expect(seenFn).toBe(evaluateSensitivePageFields);
    expect(seenSelector).toBe(SENSITIVE_FIELD_SELECTOR);
    expect([...info.identifiers]).toEqual(["api token", "password", "otp"]);
    expect(maskSensitiveValues("a=tok-longer b=tok", info.values)).toBe(
      "a=[redacted] b=[redacted]",
    );

    const failing = {
      async evaluate() {
        throw new Error("detached");
      },
    } as unknown as Page;
    expect(await collectSensitivePageInfo(failing)).toEqual({
      values: new Set<string>(),
      identifiers: new Set<string>(),
    });
  });
});
