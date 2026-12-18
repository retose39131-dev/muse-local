import { describe, expect, it } from "vitest";
import {
  loginRequestSchema,
  MIN_OWNER_PASSWORD_LENGTH,
  passkeyLoginVerifyRequestSchema,
  passkeyRegisterVerifyRequestSchema,
  passkeyRenameRequestSchema,
  setupRequestSchema,
} from "../src/index.js";

describe("owner auth request schemas", () => {
  it("accepts a passphrase at or above the minimum length", () => {
    const password = "a".repeat(MIN_OWNER_PASSWORD_LENGTH);
    expect(setupRequestSchema.safeParse({ password }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ password }).success).toBe(true);
  });

  it("rejects a short setup passphrase with a readable message", () => {
    const result = setupRequestSchema.safeParse({ password: "short" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain(
        String(MIN_OWNER_PASSWORD_LENGTH),
      );
    }
  });

  it("rejects an empty login passphrase", () => {
    expect(loginRequestSchema.safeParse({ password: "" }).success).toBe(false);
  });
});

describe("Passkey request schemas", () => {
  const credentialBase = {
    id: "cred-1",
    rawId: "cred-1",
    type: "public-key",
    clientExtensionResults: {},
  };

  it("accepts WebAuthn registration and login response payloads", () => {
    expect(
      passkeyRegisterVerifyRequestSchema.safeParse({
        flowId: "flow-1",
        name: "MacBook Touch ID",
        response: {
          ...credentialBase,
          response: {
            clientDataJSON: "e30",
            attestationObject: "o2Zmb3JtZm5vbmU",
            transports: ["internal"],
          },
        },
      }).success,
    ).toBe(true);
    expect(
      passkeyLoginVerifyRequestSchema.safeParse({
        flowId: "flow-2",
        response: {
          ...credentialBase,
          response: {
            clientDataJSON: "e30",
            authenticatorData: "AAAA",
            signature: "c2ln",
          },
        },
      }).success,
    ).toBe(true);
    expect(
      passkeyRenameRequestSchema.safeParse({ name: "Work laptop" }).success,
    ).toBe(true);
  });

  it("rejects incomplete Passkey payloads and empty names", () => {
    expect(
      passkeyRegisterVerifyRequestSchema.safeParse({
        flowId: "flow-1",
        response: credentialBase,
      }).success,
    ).toBe(false);
    expect(
      passkeyLoginVerifyRequestSchema.safeParse({
        flowId: "flow-2",
        response: {
          ...credentialBase,
          response: { clientDataJSON: "e30" },
        },
      }).success,
    ).toBe(false);
    expect(passkeyRenameRequestSchema.safeParse({ name: "   " }).success).toBe(
      false,
    );
  });
});
