import { describe, expect, it, vi } from "vitest";
import {
  SENTINEL_REASON_CODES,
  SENTINEL_REASON_TEMPLATES,
} from "@muse/shared";
import { AuthService } from "../src/auth/service.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import {
  approvalHumanDescription,
  type ApprovalRow,
} from "../src/sentinel/approval-presenter.js";
import { ApprovalService } from "../src/sentinel/approval-service.js";
import { PolicyService } from "../src/sentinel/policy-service.js";
import {
  evaluatePolicy,
  type SentinelAction,
} from "../src/sentinel/policy.js";
import { SentinelService } from "../src/sentinel/service.js";
import { zhExtra } from "../../web/src/lib/i18n-zh-extra";
import { sentinelReasonText } from "../../web/src/lib/sentinel-reason";

function createApprovalRow(overrides: Partial<ApprovalRow> = {}): ApprovalRow {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "thread-1",
    toolCallId: "call-1",
    toolName: "gmail_send",
    actionKind: "connector",
    target: "gmail",
    method: "gmail_send",
    path: null,
    params: "{}",
    editedParams: null,
    status: "pending",
    feedback: null,
    remember: false,
    decisionScope: "once",
    policyId: null,
    createdAt: 1_767_225_600_000,
    expiresAt: 1_767_225_900_000,
    decidedAt: null,
    ...overrides,
  };
}

function zhTranslate(
  key: string,
  vars: Record<string, string | number> = {},
): string {
  let text = zhExtra[key] ?? key;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

function enTranslate(
  key: string,
  vars: Record<string, string | number> = {},
): string {
  let text = key;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

function httpAction(host: string): SentinelAction {
  return {
    kind: "http",
    target: host,
    method: "GET",
    path: "/export",
    params: {},
  };
}

function createThreadFixture(): {
  handle: DatabaseHandle;
  store: ThreadStore;
  realtime: RealtimeHub;
  nowMs: () => number;
  advance: (ms: number) => void;
} {
  let current = 1_767_225_600_000;
  const clock = () => new Date(current);
  const handle = openDatabase({ dbPath: ":memory:" });
  const auth = new AuthService(handle.db, { clock });
  const realtime = new RealtimeHub(auth);
  const store = new ThreadStore({ db: handle.db, clock, realtime });
  return {
    handle,
    store,
    realtime,
    nowMs: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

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

describe("Ticket 01 v10 Sentinel brand consistency", () => {
  it("addresses the Owner as Muse in every approval description branch", () => {
    const descriptions = [
      approvalHumanDescription(
        createApprovalRow({
          actionKind: "http",
          target: "example.com",
          method: "GET",
          path: "/articles/1",
        }),
        {},
        "web",
      ),
      approvalHumanDescription(
        createApprovalRow(),
        { to: "alice@example.com", subject: "Quarterly update" },
        "gmail",
      ),
      approvalHumanDescription(
        createApprovalRow({
          target: "calendar",
          toolName: "calendar_create_event",
          method: "calendar_create_event",
        }),
        { summary: "Team sync" },
        "calendar",
      ),
      approvalHumanDescription(
        createApprovalRow({
          target: "mcp",
          toolName: "mcp_demo_lookup",
          method: "lookup",
        }),
        {},
        "mcp",
      ),
      approvalHumanDescription(
        createApprovalRow({ target: "custom", method: "sync" }),
        {},
        "connector",
      ),
      approvalHumanDescription(
        createApprovalRow({
          actionKind: "tool",
          target: "browser",
          toolName: "browser_fill_credential",
          method: "browser_fill_credential",
        }),
        {
          credentialName: "GitHub",
          credentialHost: "github.com",
          username: "owner",
        },
        "tool",
      ),
      approvalHumanDescription(
        createApprovalRow({
          actionKind: "tool",
          target: "system_file",
          toolName: "update_system_file",
          method: "update",
          path: "SOUL.md",
        }),
        { path: "SOUL.md", mode: "append", content: "New rule" },
        "tool",
      ),
      approvalHumanDescription(
        createApprovalRow({
          actionKind: "tool",
          target: "sandbox",
          toolName: "sandbox_run_command",
          method: "shell_exec",
        }),
        { command: "ls -la" },
        "shell",
      ),
      approvalHumanDescription(
        createApprovalRow({
          actionKind: "tool",
          target: "sandbox",
          toolName: "probe_tool",
          method: "probe_tool",
        }),
        {},
        "tool",
      ),
      approvalHumanDescription(
        createApprovalRow({ actionKind: "custom", method: "invoke" }),
        {},
        "connector",
      ),
    ];

    for (const description of descriptions) {
      expect(description).toContain("Muse 想要");
      expect(description).not.toContain("Phoenix");
    }
  });
});

describe("Ticket 01 v10 prompt-injection egress reason", () => {
  it("registers a locale-neutral reason template with Simplified Chinese rendering", () => {
    expect(SENTINEL_REASON_CODES).toContain(
      "prompt_injection_egress_requires_approval",
    );
    const template =
      SENTINEL_REASON_TEMPLATES.prompt_injection_egress_requires_approval;
    expect(template).toBe(
      "External input contained suspected indirect prompt injection; outbound access to {host} requires Owner approval",
    );
    expect(template).not.toMatch(/[\u3400-\u9fff]/);
    const entry = {
      reason: template,
      reasonCode: "prompt_injection_egress_requires_approval" as const,
      reasonParams: { host: "example.com" },
    };
    expect(sentinelReasonText(entry, zhTranslate)).toBe(
      "外部输入包含疑似间接提示词注入，向 example.com 发出的出站请求需要主人审批",
    );
    expect(sentinelReasonText(entry, enTranslate)).toBe(
      "External input contained suspected indirect prompt injection; outbound access to example.com requires Owner approval",
    );
  });

  it("uses the injection-specific reason only when no sensitive-data taint exists", () => {
    expect(
      evaluatePolicy(httpAction("example.com"), [], {
        runTainted: true,
        runTaintSources: ["prompt_injection_detected"],
      }),
    ).toMatchObject({
      effect: "ask",
      source: "default",
      policyId: null,
      policyName: null,
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams: { host: "example.com" },
      reason:
        "External input contained suspected indirect prompt injection; outbound access to example.com requires Owner approval",
    });

    for (const runTaintSources of [
      [],
      ["private_memory"],
      ["protected_system_file"],
      ["email_content"],
      ["prompt_injection_detected", "private_memory"],
      ["prompt_injection_detected", "protected_system_file"],
      ["prompt_injection_detected", "email_content"],
    ]) {
      expect(
        evaluatePolicy(httpAction("example.com"), [], {
          runTainted: true,
          runTaintSources,
        }),
        runTaintSources.join(","),
      ).toMatchObject({
        effect: "ask",
        reasonCode: "tainted_egress_requires_approval",
        reasonParams: { host: "example.com" },
      });
    }

    expect(
      evaluatePolicy(navigateAction("https://external.example.com/page"), [], {
        runTainted: true,
        runTaintSources: ["prompt_injection_detected"],
      }),
    ).toMatchObject({
      effect: "ask",
      reasonCode: "prompt_injection_egress_requires_approval",
      reasonParams: { host: "external.example.com" },
    });
  });

  it("passes persisted Run taint sources from SentinelService.evaluate", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const sentinel = new SentinelService(handle.db, {
        clock: () => new Date("2026-12-27T12:00:00.000Z"),
      });
      sentinel.markRunTainted("run-injection", "prompt_injection_detected");
      expect(
        sentinel.evaluate(httpAction("example.com"), {
          runId: "run-injection",
        }),
      ).toMatchObject({
        effect: "ask",
        reasonCode: "prompt_injection_egress_requires_approval",
        reasonParams: { host: "example.com" },
      });

      sentinel.markRunTainted("run-mixed", "prompt_injection_detected");
      sentinel.markRunTainted("run-mixed", "private_memory");
      expect(
        sentinel.evaluate(httpAction("example.com"), { runId: "run-mixed" }),
      ).toMatchObject({
        effect: "ask",
        reasonCode: "tainted_egress_requires_approval",
        reasonParams: { host: "example.com" },
      });

      sentinel.markRunTainted("run-private", "private_memory");
      expect(
        sentinel.evaluate(httpAction("example.com"), {
          runId: "run-private",
        }),
      ).toMatchObject({
        effect: "ask",
        reasonCode: "tainted_egress_requires_approval",
      });
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 01 v10 query hygiene", () => {
  it("resolves policy revocation for a whole Approval list with one batched policy lookup", () => {
    const now = 1_767_225_600_000;
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const policies = new PolicyService(handle.db, {
        clock: () => new Date(now),
      });
      const existingA = policies.create({
        name: "Allow A",
        effect: "allow",
        host: "a.example.com",
      });
      const existingB = policies.create({
        name: "Allow B",
        effect: "allow",
        host: "b.example.com",
      });
      const removed = policies.create({
        name: "Allow Removed",
        effect: "allow",
        host: "removed.example.com",
      });
      policies.delete(removed.id);

      const approvals = new ApprovalService(handle.db);
      const createApproval = (toolName: string) =>
        approvals.create({
          runId: null,
          threadId: "thread-1",
          toolCallId: `call-${toolName}`,
          toolName,
          action: {
            kind: "http",
            target: "example.com",
            method: "GET",
            path: "/",
            params: {},
          },
          createdAt: now,
          expiresAt: now + 60_000,
        });
      const withExistingA = createApproval("a");
      const withExistingB = createApproval("b");
      const withDeleted = createApproval("deleted");
      const withoutPolicy = createApproval("plain");
      approvals.decide(withExistingA.id, {
        status: "approved",
        decisionScope: "always",
        policyId: existingA.id,
        decidedAt: now,
      });
      approvals.decide(withExistingB.id, {
        status: "approved",
        decisionScope: "always",
        policyId: existingB.id,
        decidedAt: now + 1,
      });
      approvals.decide(withDeleted.id, {
        status: "approved",
        decisionScope: "always",
        policyId: removed.id,
        decidedAt: now + 2,
      });

      const selectSpy = vi.spyOn(handle.db, "select");
      const listed = approvals.list();
      expect(selectSpy).toHaveBeenCalledTimes(2);
      expect(listed).toHaveLength(4);
      const byId = new Map(listed.map((item) => [item.id, item]));
      expect(byId.get(withExistingA.id)).toMatchObject({
        policyId: existingA.id,
        policyRevoked: false,
      });
      expect(byId.get(withExistingB.id)).toMatchObject({
        policyId: existingB.id,
        policyRevoked: false,
      });
      expect(byId.get(withDeleted.id)).toMatchObject({
        policyId: removed.id,
        policyRevoked: true,
      });
      expect(byId.get(withoutPolicy.id)).toMatchObject({
        policyId: null,
        policyRevoked: false,
      });
    } finally {
      handle.close();
    }
  });

  it("marks a Thread read with one updated Thread DTO projection and shares it with broadcast", () => {
    const fixture = createThreadFixture();
    try {
      const side = fixture.store.createSideThread("Hygiene");
      fixture.advance(1_000);
      fixture.store.appendMessageToThread({
        threadId: side.id,
        role: "assistant",
        content: "Unread reply",
      });
      const before = fixture.store
        .listThreads({ kind: "side" })
        .find((thread) => thread.id === side.id);
      expect(before?.unreadCount).toBe(1);

      const dtoSpy = vi.spyOn(fixture.store, "threadDto");
      const broadcastSpy = vi.spyOn(fixture.realtime, "broadcast");
      fixture.advance(1_000);
      const read = fixture.store.markThreadRead(side.id);

      expect(read.unreadCount).toBe(0);
      expect(read.lastReadAt).toBe(new Date(fixture.nowMs()).toISOString());
      expect(
        dtoSpy.mock.calls.filter(([row]) => row.id === side.id),
      ).toHaveLength(1);
      const updatedEvent = broadcastSpy.mock.calls
        .map(([event]) => event)
        .find((event) => event.type === "thread.updated");
      expect(updatedEvent).toMatchObject({
        type: "thread.updated",
        thread: {
          id: side.id,
          unreadCount: 0,
          lastReadAt: read.lastReadAt,
        },
      });
    } finally {
      fixture.handle.close();
    }
  });

  it("fails safe to tainted_egress_requires_approval on unknown non-injection sources and reads taint once per evaluate()", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const sentinel = new SentinelService(handle.db);
      const recordSpy = vi.spyOn(sentinel.taint, "record");
      const sourcesSpy = vi.spyOn(sentinel.taint, "sources");
      const isTaintedSpy = vi.spyOn(sentinel.taint, "isTainted");

      sentinel.markRunTainted("run-single-read", "prompt_injection_detected");
      const decision = sentinel.evaluate(
        {
          kind: "http",
          target: "example.com",
          method: "GET",
          path: "/check",
          params: {},
        },
        { runId: "run-single-read" },
      );

      expect(decision.reasonCode).toBe("prompt_injection_egress_requires_approval");
      expect(recordSpy).toHaveBeenCalledTimes(1);
      expect(sourcesSpy).not.toHaveBeenCalled();
      expect(isTaintedSpy).not.toHaveBeenCalled();

      const unknownSourceDecision = evaluatePolicy(
        {
          kind: "http",
          target: "example.com",
          method: "GET",
          path: "/check",
          params: {},
        },
        [],
        {
          runTainted: true,
          runTaintSources: [
            "prompt_injection_detected",
            "future_sensitive_source",
          ],
        },
      );
      expect(unknownSourceDecision.reasonCode).toBe(
        "tainted_egress_requires_approval",
      );
    } finally {
      handle.close();
    }
  });
});
