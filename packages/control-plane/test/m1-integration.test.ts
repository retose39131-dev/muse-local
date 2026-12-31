import { afterEach, describe, expect, it } from "vitest";
import { EVENT_HOOK_POLICY_DOMAIN, MAIN_THREAD_ID } from "@muse/shared";
import { SandboxWorkspace } from "../../sandbox/src/workspace.js";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { createTempDir, TEST_MASTER_KEY, type TempDir } from "./helpers.js";
import {
  ScriptedLlmGateway,
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";

function createLocalWorkspaceSandbox(
  workspace: SandboxWorkspace,
): SandboxClientLike {
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: true,
      service: "muse-sandbox",
      version: "test",
      timestamp: new Date().toISOString(),
    }),
    listDirectory: (p, o) => workspace.listDirectory(p, o),
    readFile: (p, o) => workspace.readFile(p, o),
    readFileRaw: (p, o) => workspace.readFileRaw(p, o),
    writeFile: (p, c, o) => workspace.writeFile(p, c, o),
    writeFileBytes: (p, b, o) =>
      workspace.writeFile(p, Buffer.from(b).toString("base64"), {
        ...o,
        encoding: "base64",
      }),
    editFile: (p, input, o) => workspace.editFile(p, input, o),
    deleteFile: (p, o) => workspace.deleteFile(p, o),
    moveFile: (f, t, o) => workspace.moveFile(f, t, o),
    glob: (pat, p, o) => workspace.glob(pat, p, o),
    runShell: (cmd, o) => workspace.runShell(cmd, o),
    publishArtifact: (id, p, o) => workspace.publishArtifact(id, p, o),
    readArtifact: (id, o) => workspace.readArtifact(id, o),
    deleteArtifact: (id, o) => workspace.deleteArtifact(id, o),
    resetWorkspace: (o) => workspace.resetWorkspace(o),
  };
}

async function waitUntil<T>(
  check: () => T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = check();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error("Timed out waiting for condition");
}

describe("Milestone 1 end-to-end Control Plane integration", () => {
  let temp: TempDir | null = null;
  let cp: ControlPlane | null = null;

  afterEach(async () => {
    cp?.close();
    cp = null;
    await temp?.cleanup();
    temp = null;
  });

  it("registers all Milestone 1 internal tools and wires Skills, TodoStore, MuseDB, and Scripted Event Hooks", async () => {
    temp = await createTempDir("muse-m1-int");
    const workspace = new SandboxWorkspace({
      root: `${temp.dir}/workspace`,
    });
    await workspace.writeFile(
      "hooks/scripts/check.mjs",
      [
        "import fs from 'node:fs';",
        "const stateFile = process.env.MUSE_HOOK_STATE_FILE;",
        "const prev = stateFile && fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { seen: 0 };",
        "const next = { seen: prev.seen + 1 };",
        "console.log(JSON.stringify({ decision: 'wake', summary: 'Found 1 release', items: [{ id: 'v1', title: 'Release v1', url: 'https://example.com/v1', summary: 'Fresh' }], state: next }));",
      ].join("\n"),
    );
    await workspace.writeFile("notes.txt", "alpha\nbeta\ngamma\n");
    await workspace.writeFile(
      "custom-skills/bilibili-wbi/SKILL.md",
      "---\nname: Bilibili WBI Watch\ndescription: Sign WBI requests for Bilibili APIs\ntags: [bilibili, hooks]\n---\nFetch /x/web-interface/nav first.\n",
    );

    const gateway = new ScriptedLlmGateway();
    cp = createControlPlane({
      dataDir: `${temp.dir}/data`,
      masterKey: TEST_MASTER_KEY,
      llmGateway: gateway,
      sandboxClient: createLocalWorkspaceSandbox(workspace),
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    cp.models.setProviderKey("openai", "sk-test-m1");

    const requiredTools = [
      "sandbox_edit_file",
      "muse_edit",
      "read_thread_messages",
      "chat_read_messages",
      "routine_view",
      "routine_runs",
      "routine_status",
      "cron_view",
      "todo_write",
      "todo_read",
      "muse_db",
      "nothing_to_do",
      "react_to_user_message",
      "load_tool_namespace",
      "skill_search",
      "read_skill",
      "connector_search",
      "event_hook_dry_run",
      "hooks_dry_run",
    ];
    for (const name of requiredTools) {
      expect(cp.tools.get(name), `missing tool ${name}`).toBeDefined();
    }

    // Exercise wired tools in a real multi-tool Run via ChatOrchestrator
    const side = cp.chat.createSideThread("Design notes");
    cp.chat.appendMessageToThread({
      threadId: side.id,
      role: "owner",
      content: "Remember to use WBI signing.",
    });

    const hook = cp.eventHooks.create({
      name: "Scripted Release Watch",
      kind: "script",
      scriptPath: "hooks/scripts/check.mjs",
      cronExpression: "*/30 * * * *",
      actionMode: "notify",
      disableAfterRun: true,
    });

    // Scripted hooks default to Sentinel ask gate under tool.hooks:
    // dryRun reports waiting_approval with zero approvals; checkNow creates a tool.hooks approval.
    const gatedDry = await cp.eventHooks.dryRun(hook.id);
    expect(gatedDry.dryRun).toBe(true);
    expect(gatedDry.decision).toBe("waiting_approval");
    expect(cp.sentinel.listApprovals()).toHaveLength(0);

    const gatedCheck = await cp.eventHooks.checkNow(hook.id);
    expect(gatedCheck.outcome).toBe("waiting_approval");
    expect(gatedCheck.approvalId).toBeTruthy();
    const scriptApproval = cp.sentinel.approvals.get(gatedCheck.approvalId!)!;
    expect(scriptApproval).toMatchObject({
      policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      sourceKind: "event_hook",
      sourceId: hook.id,
      target: "event_hook_script",
      path: "hooks/scripts/check.mjs",
    });
    cp.chat.decideApproval(scriptApproval.id, { action: "deny" });

    // Grant explicit allow policy for this script path so dry-run & live check execute
    cp.sentinel.policies.create({
      name: "Allow Scripted Release Watch",
      effect: "allow",
      target: "event_hook_script",
      path: "hooks/scripts/check.mjs",
    });

    gateway.enqueue(
      streamToolCalls([
        {
          id: "c1",
          name: "sandbox_edit_file",
          input: { path: "notes.txt", target: "beta", replacement: "BETA" },
        },
        {
          id: "c2",
          name: "read_thread_messages",
          input: { threadId: side.id },
        },
        {
          id: "c3",
          name: "todo_write",
          input: {
            items: [{ id: "t1", content: "Dry run hook", status: "in_progress" }],
          },
        },
        {
          id: "c4",
          name: "skill_search",
          input: { query: "bilibili" },
        },
        {
          id: "c5",
          name: "load_tool_namespace",
          input: { namespace: "hooks" },
        },
        {
          id: "c6",
          name: "muse_db",
          input: { sql: "SELECT id, name, kind FROM event_hooks" },
        },
        {
          id: "c7",
          name: "react_to_user_message",
          input: { emoji: "👍" },
        },
        {
          id: "c8",
          name: "event_hook_dry_run",
          input: { hookId: hook.id },
        },
      ]),
    );
    gateway.enqueue(streamText(["All Milestone 1 internal tools succeeded."]));

    const sent = cp.chat.sendOwnerMessage(MAIN_THREAD_ID, "Verify M1 tools");
    const completed = await waitUntil(() => {
      const r = cp!.chat.getRun(sent.run.id);
      return r?.status === "completed" ? r : null;
    });
    expect(completed.status).toBe("completed");

    // Verify real side effects + dry-run state isolation
    expect((await workspace.readFile("notes.txt")).content).toBe("alpha\nBETA\ngamma\n");
    expect(cp.todoStore.get(MAIN_THREAD_ID).items).toEqual([
      { id: "t1", content: "Dry run hook", status: "in_progress" },
    ]);
    const mainState = cp.chat.getThreadState(MAIN_THREAD_ID);
    const ownerMsg = mainState.messages.find((m) => m.id === sent.message.id);
    expect(ownerMsg?.reactions.map((r) => r.emoji)).toContain("👍");

    // Dry run must NOT have created live hooks/state/<id>.json or disabled the hook
    const hookAfterDry = cp.eventHooks.get(hook.id)!;
    expect(hookAfterDry.enabled).toBe(true);
    expect(hookAfterDry.triggerCount).toBe(0);
    await expect(
      workspace.readFile(`hooks/state/${hook.id}.json`),
    ).rejects.toThrow();

    // Live check triggers and auto-disables because disableAfterRun=true
    const liveCheck = await cp.eventHooks.checkNow(hook.id);
    expect(liveCheck.outcome).toBe("triggered");
    expect(liveCheck.hook.enabled).toBe(false);
    expect(liveCheck.hook.pausedReason).toBe("completed");
    const liveState = JSON.parse(
      (await workspace.readFile(`hooks/state/${hook.id}.json`)).content,
    );
    expect(liveState).toEqual({ seen: 1 });
  });
});
