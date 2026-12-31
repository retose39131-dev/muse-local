import { afterEach, describe, expect, it } from "vitest";
import {
  evaluateSensitivePageFields,
  type EvalElement,
  type EvalRoot,
} from "../src/a11y-sensitive-eval.js";
import { SENSITIVE_FIELD_SELECTOR } from "../src/a11y-sensitive.js";

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "document",
);

function setGlobalDocument(doc: EvalRoot | undefined): void {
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
    Reflect.deleteProperty(globalThis, "document");
  }
});

interface ElementSpec {
  tagName?: string;
  id?: string;
  type?: string;
  value?: unknown;
  textContent?: string | null;
  attrs?: Record<string, string>;
  labels?: Array<{ textContent?: string | null }>;
  parentElement?: EvalElement | null;
  previousElementSibling?: EvalElement | null;
  shadowRoot?: EvalRoot | null;
}

function makeElement(spec: ElementSpec): EvalElement {
  const attrs = spec.attrs ?? {};
  return {
    tagName: spec.tagName ?? "div",
    id: spec.id,
    type: spec.type,
    value: spec.value,
    textContent: spec.textContent ?? null,
    labels: spec.labels,
    parentElement: spec.parentElement ?? null,
    previousElementSibling: spec.previousElementSibling ?? null,
    shadowRoot: spec.shadowRoot ?? null,
    getAttribute: (name: string) =>
      name in attrs ? (attrs[name] ?? null) : null,
    hasAttribute: (name: string) => name in attrs,
    matches: (selector: string) =>
      selector === "[data-flag]" && "data-flag" in attrs,
  };
}

function makeDocument(nodes: EvalElement[]): EvalRoot {
  return {
    querySelectorAll: () => nodes,
    getElementById: (id: string) =>
      nodes.find((node) => node.id === id) ?? null,
    querySelector: (selector: string) => {
      const match = /^\[id="(.+)"\]$/.exec(selector);
      if (!match) return null;
      const wanted = match[1]?.replace(/\\(["\\])/g, "$1");
      return nodes.find((node) => node.id === wanted) ?? null;
    },
  };
}

describe("Ticket 01 v26 a11y-sensitive-eval seam", () => {
  it("collects explicit, semantic (en/zh), labelled, and Shadow DOM propagated sensitive fields", () => {
    const passwordInput = makeElement({
      tagName: "input",
      id: "pw",
      type: "password",
      value: "pw-secret",
      attrs: { type: "password", name: "password" },
    });
    const otpInput = makeElement({
      tagName: "input",
      id: "otp",
      value: "654321",
      attrs: { autocomplete: "one-time-code", "aria-label": "Login OTP" },
    });
    const markedDiv = makeElement({
      tagName: "div",
      id: "recovery",
      textContent: " recovery-words ",
      attrs: { "data-muse-sensitive": "", role: "textbox" },
    });
    const dataSensitiveInput = makeElement({
      tagName: "input",
      id: "pin-box",
      value: "9988",
      attrs: { "data-sensitive": "true" },
    });
    const zhLabel = makeElement({
      tagName: "label",
      textContent: "验证码",
      attrs: { for: "zh-code" },
    });
    const zhInput = makeElement({
      tagName: "input",
      id: "zh-code",
      value: "112233",
    });
    const wrappingLabel = makeElement({
      tagName: "label",
      textContent: "API token",
    });
    const wrappedInput = makeElement({
      tagName: "input",
      id: "api-tok",
      value: "tok-xyz",
      parentElement: wrappingLabel,
    });
    const prevHeading = makeElement({
      tagName: "span",
      textContent: "Secret key",
    });
    const prevInput = makeElement({
      tagName: "input",
      id: "prev-sec",
      value: "prev-secret",
      previousElementSibling: prevHeading,
    });
    const nestedLabel = makeElement({
      tagName: "span",
      id: "nested-lbl",
      textContent: "Passphrase",
    });
    const nestedInput = makeElement({
      tagName: "input",
      id: "nested-input",
      value: "nested-phrase",
      attrs: { "aria-labelledby": "nested-lbl" },
    });
    const shadowInner = makeElement({
      tagName: "input",
      id: "inner-secret",
      value: "shadow-propagated",
    });
    const shadowRoot: EvalRoot = {
      querySelectorAll: () => [shadowInner],
    };
    const sensitiveHost = makeElement({
      tagName: "muse-secret-host",
      attrs: { "data-muse-sensitive": "1" },
      shadowRoot,
    });
    const plainHostInner = makeElement({
      tagName: "input",
      id: "plain-inner",
      value: "plain-shadow-secret",
      attrs: { "aria-label": "One-time code" },
    });
    const plainHost = makeElement({
      tagName: "muse-panel",
      shadowRoot: {
        querySelectorAll: () => [plainHostInner],
      },
    });
    const emailInput = makeElement({
      tagName: "input",
      id: "email",
      type: "email",
      value: "owner@example.com",
      attrs: { "aria-label": "Email address", type: "email" },
    });
    const toggleButton = makeElement({
      tagName: "button",
      textContent: "Toggle",
      attrs: { "aria-label": "Toggle password visibility" },
    });

    const nodes = [
      passwordInput,
      otpInput,
      markedDiv,
      dataSensitiveInput,
      zhLabel,
      zhInput,
      wrappingLabel,
      wrappedInput,
      prevHeading,
      prevInput,
      nestedLabel,
      nestedInput,
      sensitiveHost,
      plainHost,
      emailInput,
      toggleButton,
    ];
    setGlobalDocument(makeDocument(nodes));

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
        "nested-phrase",
        "shadow-propagated",
        "plain-shadow-secret",
      ]),
    );
    expect(values).not.toContain("owner@example.com");
    expect(values).not.toContain("Toggle");
    expect(entries.some((entry) => entry.identifiers.includes("验证码"))).toBe(
      true,
    );
    expect(
      entries.some((entry) => entry.identifiers.includes("Passphrase")),
    ).toBe(true);
    expect(
      entries.some((entry) => entry.identifiers.includes("Login OTP")),
    ).toBe(true);
  });

  it("honors custom selectors, document fallbacks, and missing documents without throwing", () => {
    setGlobalDocument(undefined);
    expect(evaluateSensitivePageFields(SENSITIVE_FIELD_SELECTOR)).toEqual([]);

    const externalLabel = makeElement({
      tagName: "span",
      id: "lbl-ext",
      textContent: "OTP label",
    });
    const externalInput = makeElement({
      tagName: "input",
      id: "ext-input",
      value: "ext-secret",
      attrs: { "aria-labelledby": "lbl-ext" },
    });
    const qsOnlyDoc: EvalRoot = {
      querySelectorAll: () => [externalInput],
      querySelector: (selector: string) => {
        if (selector === '[id="lbl-ext"]') return externalLabel;
        return null;
      },
    };
    setGlobalDocument(qsOnlyDoc);
    expect(evaluateSensitivePageFields(SENSITIVE_FIELD_SELECTOR)).toEqual([
      { identifiers: ["ext-input", "OTP label", "lbl-ext"], value: "ext-secret" },
    ]);

    const flagged = makeElement({
      tagName: "div",
      id: "flag-field",
      textContent: "flag-value",
      attrs: { "data-flag": "yes" },
    });
    const ordinary = makeElement({
      tagName: "input",
      id: "ordinary",
      value: "ordinary-value",
    });
    setGlobalDocument(makeDocument([flagged, ordinary]));
    expect(evaluateSensitivePageFields("[data-flag]")).toEqual([
      { identifiers: ["flag-field"], value: "flag-value" },
    ]);
  });
});
