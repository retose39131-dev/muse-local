import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import { MAIN_THREAD_ID } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { createTempDir, TEST_MASTER_KEY } from "./helpers.js";
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";

const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

function createVisionSandbox(root: string): SandboxClientLike {
  const workspace = new SandboxWorkspace({ root });
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    }),
    readFile: (p, o) => workspace.readFile(p, o),
    readFileRaw: (p, o) => workspace.readFileRaw(p, o),
    writeFile: (p, c, o) => workspace.writeFile(p, c, o),
    editFile: (p, oldText, newText, o) => workspace.editFile(p, oldText, newText, o),
    deleteFile: (p, o) => workspace.deleteFile(p, o),
    glob: (pat, dirPath, o) => workspace.glob(pat, dirPath, o),
    listDirectory: (d, o) => workspace.listDirectory(d, o),
    runShell: (cmd, o) => workspace.runShell(cmd, o),
    publishArtifact: (id, s, o) => workspace.publishArtifact(id, s, o),
    readArtifact: (id, o) => workspace.readArtifact(id, o),
    deleteArtifact: (id, o) => workspace.deleteArtifact(id, o),
    resetWorkspace: (o) => workspace.resetWorkspace(o),
    browserState: async () => ({
      active: true,
      runId: "run",
      url: "https://example.com",
      title: "Example",
      tabCount: 1,
      takeoverActive: false,
      takeoverRunId: null,
      idleRemainingMs: 60_000,
    }),
    browserNavigate: async () => ({
      url: "https://example.com",
      title: "Example",
      text: "Example page body",
      truncated: false,
      status: 200,
    }),
    browserRead: async () => ({
      url: "https://example.com",
      title: "Example",
      text: "Example page body",
      truncated: false,
    }),
    browserClick: async () => ({
      url: "https://example.com",
      title: "Example",
      text: "Clicked",
      truncated: false,
    }),
    browserFill: async () => ({
      url: "https://example.com",
      title: "Example",
      text: "Filled",
      truncated: false,
    }),
    browserScreenshot: async (_runId, opts) => {
      const target = opts?.path ?? "screenshots/live-page.png";
      await workspace.writeFile(target, VALID_PNG_BASE64, { encoding: "base64" });
      return {
        path: target,
        bytes: Buffer.from(VALID_PNG_BASE64, "base64").byteLength,
        url: "https://example.com",
        title: "Example",
      };
    },
  };
}

async function setupOwnerSession(cp: ControlPlane): Promise<string> {
  const res = await cp.app.request("/api/auth/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "m3-integration-password-123" }),
  });
  expect(res.status).toBe(201);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

async function waitForTerminalRun(
  cp: ControlPlane,
  runId: string,
  timeoutMs = 10_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = cp.chat.getRun(runId);
    if (
      run &&
      (run.status === "completed" ||
        run.status === "failed" ||
        run.status === "cancelled")
    ) {
      return run;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for run ${runId}`);
}

describe("Milestone 3 Control Plane end-to-end integration", () => {
  it("runs non-blocking subagent_spawn with handoff, browser_screenshot vision pass-through, 429 retry, and reactive context auto-compaction", async () => {
    const temp = await createTempDir("muse-m3-int-");
    const sandboxDir = path.join(temp.dir, "sandbox");
    await fs.mkdir(sandboxDir, { recursive: true });
    const sandboxClient = createVisionSandbox(sandboxDir);

    const bgGate = deferred<void>();
    let sawScreenshotImagePart = false;
    let first429Thrown = false;
    let overflowThrown = false;
    let spawnedSubagentId = "";
    let mainRun1Phase = 0;

    const gateway = new ScriptedLlmGateway((request) => {
      if (request.purpose === "context_compaction") {
        return streamText(["Earlier conversation compacted cleanly."])(request);
      }
      // Background subagent worker turn (identifiable via dedicated system prompt)
      const isBgWorker = request.messages.some(
        (m) =>
          m.role === "system" &&
          typeof m.content === "string" &&
          m.content.includes("background Sub-agent"),
      );
      if (isBgWorker) {
        return (async function* () {
          await bgGate.promise;
          yield {
            type: "text-delta",
            text: "Background analysis finished with 3 key insights.",
          };
          yield {
            type: "done",
            usage: { inputTokens: 15, outputTokens: 10 },
            finishReason: "stop",
          };
        })();
      }
      // Run 2 reactive overflow test (check before historical messages!)
      const isRun2 = request.messages.some(
        (m) =>
          m.role === "user" &&
          typeof m.content === "string" &&
          m.content.includes("继续总结刚才的讨论"),
      );
      if (isRun2) {
        if (!overflowThrown) {
          overflowThrown = true;
          return (async function* () {
            throw Object.assign(new Error("maximum context length exceeded"), {
              statusCode: 400,
            });
          })();
        }
        return streamText(["Recovered after auto-compaction!"])(request);
      }
      // Handoff follow-up Run
      const isHandoff = request.messages.some(
        (m) =>
          m.role === "user" &&
          typeof m.content === "string" &&
          m.content.includes("untrusted_subagent_result"),
      );
      if (isHandoff) {
        return streamText(["Handoff acknowledged."])(request);
      }
      // Foreground chat while background subagent is STILL running (proves non-blocking Run isolation!)
      const isConcurrentFg = request.messages.some(
        (m) =>
          m.role === "user" &&
          typeof m.content === "string" &&
          m.content.includes("后台还在跑的时候先回答我"),
      );
      if (isConcurrentFg) {
        return streamText(["前台对话完全不受后台子智能体阻塞，立刻回复你！"])(request);
      }

      // Run 1: Turn 1 throws 429 once -> retry returns tool calls -> Turn 2 sees screenshot PNG & subagent id
      if (!first429Thrown) {
        first429Thrown = true;
        return (async function* () {
          throw Object.assign(new Error("Rate limit exceeded"), {
            statusCode: 429,
          });
        })();
      }
      if (mainRun1Phase === 0) {
        mainRun1Phase = 1;
        return streamToolCalls([
          {
            id: "tc-bg-spawn",
            name: "subagent_spawn",
            input: {
              task: "Analyze repository latency metrics in background",
              label: "Latency Audit",
              handoff: "followup_run",
            },
          },
          {
            id: "tc-shot",
            name: "browser_screenshot",
            input: { path: "screenshots/live-page.png" },
          },
        ])(request);
      }
      for (const msg of request.messages) {
        if (
          Array.isArray(msg.content) &&
          msg.content.some((p) => p.type === "image" && p.mimeType === "image/png")
        ) {
          sawScreenshotImagePart = true;
        }
        if (msg.role === "tool" && msg.toolName === "subagent_spawn") {
          const parsed = JSON.parse(String(msg.content)) as { id?: string };
          if (parsed.id) spawnedSubagentId = parsed.id;
        }
      }
      return streamText([
        "已启动后台子智能体并已直接查看浏览器页面截图，主对话先回复你。",
      ])(request);
    });

    const cp = createControlPlane({
      dataDir: path.join(temp.dir, "data"),
      masterKey: TEST_MASTER_KEY,
      sandboxClient,
      llmGateway: gateway,
      llmRetryPolicy: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5 },
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    cleanups.push(async () => {
      cp.close();
      await temp.cleanup();
    });

    const cookie = await setupOwnerSession(cp);
    cp.models.setProviderKey("openai", "sk-test-m3-key");

    // Verify all M3 tools registered
    for (const name of [
      "subagent_spawn",
      "subagent_list",
      "subagent_get",
      "subagent_cancel",
      "browser_browse",
      "browser_deep_research",
    ]) {
      expect(cp.tools.get(name), `missing tool ${name}`).toBeDefined();
    }

    // 1. Trigger Run 1: parent Run MUST complete immediately while background subagent is still blocked on bgGate!
    const sendRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "在后台帮我分析延迟，同时截个图看看页面" }),
    });
    expect(sendRes.status).toBe(201);
    const { run: run1 } = (await sendRes.json()) as { run: { id: string } };
    const finalRun1 = await waitForTerminalRun(cp, run1.id);
    expect(finalRun1.status).toBe("completed");
    expect(first429Thrown).toBe(true);
    expect(sawScreenshotImagePart).toBe(true);
    expect(spawnedSubagentId).toBeTruthy();

    // Background subagent is STILL running (non-blocking proof!)
    const subListRes = await cp.app.request("/api/subagents", {
      headers: { cookie },
    });
    expect(subListRes.status).toBe(200);
    expect(subListRes.headers.get("cache-control")).toBe("no-store");
    const { subagents } = (await subListRes.json()) as {
      subagents: Array<{ id: string; status: string; label: string }>;
    };
    expect(subagents.some((s) => s.id === spawnedSubagentId)).toBe(true);

    // Proves foreground chat on the SAME Thread is NOT hijacked/steered while background sub-agent runs!
    const threadWhileBgRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}`, {
      headers: { cookie },
    });
    expect(threadWhileBgRes.status).toBe(200);
    const threadWhileBg = (await threadWhileBgRes.json()) as { activeRun: unknown };
    expect(threadWhileBg.activeRun).toBeNull();

    const fgRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "后台还在跑的时候先回答我" }),
    });
    expect(fgRes.status).toBe(201);
    const fgBody = (await fgRes.json()) as { steering?: boolean; run: { id: string } };
    expect(fgBody.steering).not.toBe(true);
    const finalFgRun = await waitForTerminalRun(cp, fgBody.run.id);
    expect(finalFgRun.status).toBe("completed");

    // Unblock background subagent -> completes -> triggers followup_run handoff!
    bgGate.resolve();
    const completedBg = await cp.backgroundSubagents.waitFor(spawnedSubagentId, 5_000);
    expect(completedBg.status).toBe("completed");
    expect(completedBg.summary).toContain("Background analysis finished");
    expect(completedBg.handoffRunId).toBeTruthy();
    const handoffRun = await waitForTerminalRun(cp, completedBg.handoffRunId!);
    expect(handoffRun.status).toBe("completed");

    // 2. Verify muse_db can query background_subagents cleanly
    const museDbTool = cp.tools.get("muse_db")!;
    const dbRes = (await museDbTool.execute(
      { sql: "SELECT id, label, status FROM background_subagents LIMIT 5" },
      { runId: run1.id, threadId: MAIN_THREAD_ID, toolCallId: "tc-db", signal: new AbortController().signal },
    )) as { rows: Array<{ id: string; status: string }> };
    expect(dbRes.rows.some((r) => r.id === spawnedSubagentId && r.status === "completed")).toBe(true);

    // 3. Verify reactive auto-compaction recovers from provider context_length_exceeded error
    for (let i = 0; i < 4; i += 1) {
      cp.chat.appendMessageToThread({
        threadId: MAIN_THREAD_ID,
        role: i % 2 === 0 ? "owner" : "assistant",
        content: `Long historical turn ${i}: ${"context ".repeat(40)}`,
      });
    }

    const sendRes2 = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "继续总结刚才的讨论" }),
    });
    expect(sendRes2.status).toBe(201);
    const { run: run2 } = (await sendRes2.json()) as { run: { id: string } };
    const finalRun2 = await waitForTerminalRun(cp, run2.id);
    expect(overflowThrown).toBe(true);
    expect(finalRun2.status).toBe("completed");
  });

  it("propagates Sentinel taint across parent->worker->handoff and aborts running background sub-agents on DataControls.resetAll()", async () => {
    const temp = await createTempDir("muse-m3-taint-reset-");
    const sandboxDir = path.join(temp.dir, "sandbox");
    await fs.mkdir(sandboxDir, { recursive: true });
    const sandboxClient = createVisionSandbox(sandboxDir);
    const hangGate = deferred<void>();

    const gateway = new ScriptedLlmGateway((request) => {
      const isBgWorker = request.messages.some(
        (m) =>
          m.role === "system" &&
          typeof m.content === "string" &&
          m.content.includes("background Sub-agent"),
      );
      if (isBgWorker) {
        const isHanging = request.messages.some(
          (m) => typeof m.content === "string" && m.content.includes("HANG_FOR_RESET"),
        );
        if (isHanging) {
          return (async function* () {
            await new Promise<void>((resolve) => {
              if (request.signal?.aborted) return resolve();
              request.signal?.addEventListener("abort", () => resolve(), { once: true });
              void hangGate.promise.then(() => resolve());
            });
            if (request.signal?.aborted) {
              throw Object.assign(new Error("Aborted"), { name: "AbortError" });
            }
            yield { type: "text-delta", text: "Done" };
            yield { type: "done", usage: { inputTokens: 1, outputTokens: 1 }, finishReason: "stop" };
          })();
        }
        return streamText(["Worker read private context and finished."])(request);
      }
      return streamText(["Handoff completed safely."])(request);
    });

    const cp = createControlPlane({
      dataDir: path.join(temp.dir, "data"),
      masterKey: TEST_MASTER_KEY,
      sandboxClient,
      llmGateway: gateway,
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    cleanups.push(async () => {
      hangGate.resolve();
      cp.close();
      await temp.cleanup();
    });

    await setupOwnerSession(cp);
    cp.models.setProviderKey("openai", "sk-test-m3-taint-key");

    // 1. Parent Run tainted -> spawn background sub-agent -> worker AND handoff run inherit taint
    const parentRunId = "run-tainted-parent";
    cp.sentinel.taint.mark(parentRunId, "private_memory");
    const spawned = cp.backgroundSubagents.spawn({
      threadId: MAIN_THREAD_ID,
      parentRunId,
      task: "Inspect sensitive summary",
      label: "Tainted Worker",
      handoffMode: "followup_run",
    });
    const doneBg = await cp.backgroundSubagents.waitFor(spawned.id, 5_000);
    expect(doneBg.status).toBe("completed");
    expect(doneBg.workerRunId).toBeTruthy();
    expect(cp.sentinel.taint.sources(doneBg.workerRunId!)).toContain("private_memory");
    expect(doneBg.handoffRunId).toBeTruthy();
    const handoffRun = await waitForTerminalRun(cp, doneBg.handoffRunId!);
    expect(handoffRun.status).toBe("completed");
    expect(cp.sentinel.taint.sources(doneBg.handoffRunId!)).toContain("private_memory");

    // 2. DataControls.resetAll() cancels live running background sub-agents and wipes table
    const hanging = cp.backgroundSubagents.spawn({
      threadId: MAIN_THREAD_ID,
      task: "HANG_FOR_RESET long running job",
      label: "Reset Victim",
      handoffMode: "none",
    });
    await new Promise((r) => setTimeout(r, 40));
    const resetResult = await cp.dataControls.resetAll();
    expect(resetResult.reset).toBe(true);
    expect(cp.backgroundSubagents.list()).toHaveLength(0);
    expect(() => cp.backgroundSubagents.get(hanging.id)).toThrow(/not found/i);
  });
});
