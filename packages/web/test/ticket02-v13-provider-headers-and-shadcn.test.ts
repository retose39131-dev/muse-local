import { describe, expect, it } from "vitest";
import { translateText, type Translate } from "../src/lib/i18n";
import {
  buildCustomProviderUpdateRequest,
  validateCustomProviderDraft,
} from "../src/lib/model-providers-draft";

const en: Translate = (key, vars) => translateText("en", key, vars);
const zh: Translate = (key, vars) => translateText("zh-CN", key, vars);

const EDIT_BASE = {
  editingProviderId: "custom_1",
  name: "My Gateway",
  baseUrl: "https://gateway.example.com/v1",
  apiKey: "",
  headersInput: "",
};

describe("Ticket 02 v13 custom provider header preservation", () => {
  it("omits headers on update when the draft is blank and clearHeaders is false", () => {
    const validation = validateCustomProviderDraft(EDIT_BASE, en);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    expect(validation.clearHeaders).toBe(false);

    const request = buildCustomProviderUpdateRequest(
      validation,
      "openai-compatible",
    );
    expect(request).toEqual({
      name: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
    });
    expect(request).not.toHaveProperty("headers");
  });

  it("sends headers: null when clearHeaders is true and no new headers are typed", () => {
    const validation = validateCustomProviderDraft(
      { ...EDIT_BASE, clearHeaders: true },
      en,
    );
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;

    expect(
      buildCustomProviderUpdateRequest(validation, "anthropic-compatible"),
    ).toEqual({
      name: "My Gateway",
      protocol: "anthropic-compatible",
      baseUrl: "https://gateway.example.com/v1",
      headers: null,
    });
  });

  it("sends parsed headers when the owner types replacement headers", () => {
    const validation = validateCustomProviderDraft(
      {
        ...EDIT_BASE,
        headersInput: "X-Api-Key: secret\nX-Trace: 1",
        clearHeaders: true,
      },
      en,
    );
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;

    expect(
      buildCustomProviderUpdateRequest(validation, "openai-compatible"),
    ).toEqual({
      name: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
      headers: { "X-Api-Key": "secret", "X-Trace": "1" },
    });
  });

  it("rejects editing a provider with a blank baseUrl", () => {
    expect(
      validateCustomProviderDraft(
        { ...EDIT_BASE, baseUrl: "   " },
        en,
      ),
    ).toEqual({
      ok: false,
      errorText: "Name and Base URL are required.",
    });
    expect(
      validateCustomProviderDraft(
        { ...EDIT_BASE, name: " ", baseUrl: "https://gateway.example.com/v1" },
        zh,
      ),
    ).toEqual({
      ok: false,
      errorText: "请填写名称和 Base URL。",
    });
  });
});
