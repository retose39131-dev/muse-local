import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import {
  collectSensitivePageInfo,
  maskSensitiveValues,
  normalizeIdentifier,
} from "../src/a11y-sensitive.js";
import {
  parseAriaSnapshotYaml,
  renderAccessibilityTree,
} from "../src/a11y-parser.js";
import { captureAccessibilitySnapshot } from "../src/a11y.js";

describe("Ticket 03 v10 Sandbox a11y-sensitive module", () => {
  it("masks every sensitive value longest-first so overlapping secrets cannot leak", () => {
    const values = new Set(["hunter2-secret", "hunter2-secret-999"]);
    expect(maskSensitiveValues("pw=hunter2-secret-999 fallback=hunter2-secret", values)).toBe(
      "pw=[redacted] fallback=[redacted]",
    );
    expect(maskSensitiveValues("nothing to hide", new Set())).toBe(
      "nothing to hide",
    );
    expect(maskSensitiveValues("", values)).toBe("");
  });

  it("normalizes field identifiers for sensitive semantic matching", () => {
    expect(normalizeIdentifier("  Password \n  Field  ")).toBe(
      "password field",
    );
  });

  it("collects normalized sensitive identifiers and non-empty values from the page", async () => {
    let seenSelector = "";
    const page = {
      async evaluate(
        _callback: unknown,
        selector: string,
      ): Promise<unknown> {
        seenSelector = selector;
        return [
          { identifiers: ["  Password ", "", "One-time code"], value: "s3cret" },
          { identifiers: ["OTP"], value: "" },
          null,
        ];
      },
    } as unknown as Page;

    const info = await collectSensitivePageInfo(page);

    expect(seenSelector).toContain('input[type="password"]');
    expect(seenSelector).toContain("[data-muse-sensitive]");
    expect([...info.values]).toEqual(["s3cret"]);
    expect([...info.identifiers]).toEqual([
      "password",
      "one-time code",
      "otp",
    ]);
  });

  it("returns empty sensitive info when page evaluation fails or returns a non-array", async () => {
    const failing = {
      evaluate: async () => {
        throw new Error("page closed");
      },
    } as unknown as Page;
    expect(await collectSensitivePageInfo(failing)).toEqual({
      values: new Set<string>(),
      identifiers: new Set<string>(),
    });

    const malformed = {
      evaluate: async () => ({ identifiers: ["password"], value: "secret" }),
    } as unknown as Page;
    expect(await collectSensitivePageInfo(malformed)).toEqual({
      values: new Set<string>(),
      identifiers: new Set<string>(),
    });
  });
});

describe("Ticket 03 v10 Sandbox a11y-parser module", () => {
  it("parses Playwright ariaSnapshot YAML lines into nested node trees", () => {
    const yaml = [
      "# document outline",
      '- heading "Login" [level=1]',
      '  - textbox "Email" [ref=e12]: owner@example.com',
      '  - button "Sign in" [disabled]',
      "- generic:",
      '  - text: "Welcome \\"back\\""',
      "ignored free text",
    ].join("\n");

    expect(parseAriaSnapshotYaml(yaml)).toEqual([
      {
        role: "heading",
        name: "Login",
        level: 1,
        children: [
          {
            role: "textbox",
            name: "Email",
            ref: "e12",
            text: "owner@example.com",
            children: [],
          },
          {
            role: "button",
            name: "Sign in",
            disabled: true,
            children: [],
          },
        ],
      },
      {
        role: "generic",
        children: [
          {
            role: "text",
            text: 'Welcome "back"',
            children: [],
          },
        ],
      },
    ]);
  });

  it("renders the accessibility tree with states, refs, text escaping and indentation", () => {
    const text = renderAccessibilityTree([
      {
        role: "heading",
        name: "Login",
        value: null,
        ref: "e1",
        states: { level: 1, disabled: true, checked: false },
        children: [
          {
            role: "text",
            name: null,
            value: 'Line "one"',
            ref: null,
            states: {},
            children: [],
          },
        ],
      },
      {
        role: "textbox",
        name: "Email",
        value: "owner@example.com",
        ref: "e12",
        states: { required: true },
        children: [],
      },
    ]);

    expect(text).toBe(
      [
        '- heading "Login" level=1 disabled [ref=e1]:',
        '  - text: Line \\"one\\"',
        '- textbox "Email" required [ref=e12]: owner@example.com',
      ].join("\n"),
    );
  });
});

describe("Ticket 03 v10 Sandbox a11y orchestrator", () => {
  it("captures raw nodes, redacts sensitive inputs and truncates to maxChars", async () => {
    const rawNodes = [
      { role: "textbox", name: "Password", text: "hunter2-secret", children: [] },
      { role: "textbox", name: "Email", text: "owner@example.com", children: [] },
      { role: "button", name: "Sign in", children: [] },
    ];
    const page = {
      ariaSnapshotJSON: async () => rawNodes,
      async evaluate() {
        return [{ identifiers: ["Password"], value: "hunter2-secret" }];
      },
    } as unknown as Page;

    const result = await captureAccessibilitySnapshot(page, {
      maxChars: 20_000,
    });

    expect(result.sensitiveValues.has("hunter2-secret")).toBe(true);
    expect(result.snapshot.nodes[0]).toMatchObject({
      role: "textbox",
      name: "Password",
      value: "[redacted]",
    });
    expect(result.snapshot.nodes[1]).toMatchObject({
      role: "textbox",
      name: "Email",
      value: "owner@example.com",
    });
    expect(result.snapshot.text).toBe(
      [
        '- textbox "Password": [redacted]',
        '- textbox "Email": owner@example.com',
        '- button "Sign in"',
      ].join("\n"),
    );
    expect(result.snapshot.text).not.toContain("hunter2-secret");

    const truncated = await captureAccessibilitySnapshot(page, { maxChars: 10 });
    expect(truncated.snapshot.text).toBe(
      '- textbox \n…[accessibility tree truncated]',
    );
  });
});
