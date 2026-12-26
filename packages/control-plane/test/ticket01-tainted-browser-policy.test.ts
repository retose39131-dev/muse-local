import { describe, expect, it } from "vitest";
import type { PolicyDto } from "@muse/shared";
import {
  evaluatePolicy,
  type SentinelAction,
} from "../src/sentinel/policy.js";

function navigateAction(url: string): SentinelAction {
  return {
    kind: "tool",
    target: "browser",
    method: "browser_navigate",
    path: url,
    params: { url },
    access: "write",
  };
}

function allowHostPolicy(host: string): PolicyDto {
  return {
    id: "policy-allow-host",
    name: `Allow ${host}`,
    effect: "allow",
    target: null,
    connector: null,
    action: null,
    host,
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("Ticket 01 browser_navigate tainted egress policy", () => {
  it("downgrades external browser_navigate to ask when the Run is tainted", () => {
    expect(
      evaluatePolicy(navigateAction("https://external.example.com/page"), [], {
        runTainted: true,
      }),
    ).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "external.example.com" },
    });

    expect(
      evaluatePolicy(navigateAction("https://external.example.com/page"), [], {
        runTainted: false,
      }).effect,
    ).toBe("allow");
  });

  it("keeps trusted loopback navigation and explicit allow rules untouched", () => {
    for (const url of [
      "http://localhost:4173/login",
      "http://127.0.0.1:8080/",
      "http://[::1]:3000/health",
    ]) {
      expect(
        evaluatePolicy(navigateAction(url), [], { runTainted: true }),
      ).toMatchObject({ effect: "allow", source: "default" });
    }

    expect(
      evaluatePolicy(
        navigateAction("https://external.example.com/page"),
        [allowHostPolicy("external.example.com")],
        { runTainted: true },
      ),
    ).toMatchObject({
      effect: "allow",
      source: "rule",
      policyName: "Allow external.example.com",
    });
  });

  it("does not trust external domains that merely start with 127.", () => {
    for (const url of [
      "https://127.0.0.1.evil.com/page",
      "https://127.evil.com/page",
      "https://127.0.0.1.attacker.example/",
    ]) {
      expect(
        evaluatePolicy(navigateAction(url), [], { runTainted: true }),
      ).toMatchObject({
        effect: "ask",
        source: "default",
        reasonCode: "tainted_egress_requires_approval",
      });
    }
  });

  it("still trusts valid IPv4 loopback literals across the 127.0.0.0/8 range", () => {
    for (const url of [
      "http://127.0.0.1:8080/",
      "http://127.0.0.2/",
      "http://127.255.255.254:9000/path",
    ]) {
      expect(
        evaluatePolicy(navigateAction(url), [], { runTainted: true }),
      ).toMatchObject({ effect: "allow", source: "default" });
    }
  });
});
