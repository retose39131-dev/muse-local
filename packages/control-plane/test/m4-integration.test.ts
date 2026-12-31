import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import { MAIN_THREAD_ID } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { createTempDir, TEST_MASTER_KEY } from "./helpers.js";
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

function createLocalSandbox(root: string): SandboxClientLike {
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
    editFile: (p, input) => workspace.editFile(p, input.target, input.replacement, { replaceAll: input.replaceAll }),
    deleteFile: (p, o) => workspace.deleteFile(p, o),
    glob: (pat, dirPath, o) => workspace.glob(pat, dirPath, o),
    listDirectory: (d, o) => workspace.listDirectory(d, o),
    runShell: (cmd, o) => workspace.runShell(cmd, o),
    publishArtifact: (id, s, o) => workspace.publishArtifact(id, s, o),
    readArtifact: (id, o) => workspace.readArtifact(id, o),
    deleteArtifact: (id, o) => workspace.deleteArtifact(id, o),
    resetWorkspace: (o) => workspace.resetWorkspace(o),
  };
}

async function setupOwnerSession(cp: ControlPlane): Promise<string> {
  const res = await cp.app.request("/api/auth/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "m4-integration-password-123" }),
  });
  expect(res.status).toBe(201);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

describe("Milestone 4 Control Plane end-to-end integration", () => {
  it("wires API access Vault+Stand-in Token, two-phase forget, real Goal subgoals/progress, Feed regenerate, self-improvement loops, muse_db, and DataControls.resetAll()", async () => {
    const temp = await createTempDir("muse-m4-int-");
    const sandboxDir = path.join(temp.dir, "sandbox");
    await fs.mkdir(sandboxDir, { recursive: true });
    const sandboxClient = createLocalSandbox(sandboxDir);

    const gateway = new ScriptedLlmGateway((request) => {
      if (request.purpose === "feed_regenerate") {
        return streamText([
          JSON.stringify([
            {
              title: "M4 Integration Briefing",
              content: "Freshly curated briefing grounded in Owner guidance.",
              summary: "Curated briefing summary",
              category: "AI",
              tags: ["m4", "briefing"],
              source: "Muse Feed Curation",
            },
          ]),
        ])(request);
      }
      return streamText([
        JSON.stringify([
          {
            category: "效率",
            title: "整理每周目标进度",
            description: "基于目标子任务自动生成回顾。",
            prompt: "帮我检查本周目标子任务进展",
          },
        ]),
      ])(request);
    });

    const cp = createControlPlane({
      dataDir: path.join(temp.dir, "data"),
      masterKey: TEST_MASTER_KEY,
      sandboxClient,
      llmGateway: gateway,
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      selfImprovementSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    cleanups.push(async () => {
      cp.close();
      await temp.cleanup();
    });

    const cookie = await setupOwnerSession(cp);
    cp.models.setProviderKey("openai", "sk-test-m4-key");

    // 1. All Milestone 4 tools registered and properly namespaced
    for (const name of [
      "credentials_request_api_access",
      "credentials_list_api_access_requests",
      "credentials_check_api_access",
      "forget_plan",
      "forget_confirm",
      "forget_cancel",
      "goal_add_subgoal",
      "goal_toggle_subgoal",
      "goal_delete_subgoal",
      "goal_list_subgoals",
      "goal_log_progress",
      "goal_list_progress",
      "feed_prompt_get",
      "feed_prompt_update",
      "feed_regenerate",
      "self_improvement_status",
      "self_improvement_configure",
      "self_improvement_run",
    ]) {
      expect(cp.tools.get(name), `missing tool ${name}`).toBeDefined();
    }

    const toolCtx = {
      runId: "run-m4-int",
      threadId: MAIN_THREAD_ID,
      toolCallId: "tc-m4",
      signal: new AbortController().signal,
    };

    // 2. API Access request -> Owner fulfills via HTTP -> Check returns ONLY Stand-in Token placeholder (NEVER real secret!)
    const reqTool = cp.tools.get("credentials_request_api_access")!;
    const reqResult = (await reqTool.execute(
      {
        serviceName: "GitHub API",
        providerKind: "bearer_token",
        allowedHosts: ["api.github.com"],
        allowedMethods: ["GET"],
        description: "Inspect repository releases",
      },
      toolCtx,
    )) as { request: { id: string; status: string } };
    expect(reqResult.request.status).toBe("pending");

    const realSecret = "ghp_super_real_secret_value_999";
    const fulfillRes = await cp.app.request(
      `/api/credentials/api-access-requests/${reqResult.request.id}/fulfill`,
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ secret: realSecret }),
      },
    );
    expect(fulfillRes.status).toBe(200);
    expect(fulfillRes.headers.get("cache-control")).toBe("no-store");
    const fulfillText = await fulfillRes.text();
    expect(fulfillText).not.toContain(realSecret);

    const checkTool = cp.tools.get("credentials_check_api_access")!;
    const checkResult = (await checkTool.execute(
      { requestId: reqResult.request.id },
      toolCtx,
    )) as { ready: boolean; standInToken: string | null };
    expect(checkResult.ready).toBe(true);
    expect(checkResult.standInToken).toMatch(/^muse_st_/);
    expect(JSON.stringify(checkResult)).not.toContain(realSecret);

    // Verify SentinelProxy StandInToken lookup resolves to Vault secret cleanly!
    const standInRecord = cp.sentinel.standInTokens.findByToken(checkResult.standInToken!);
    expect(standInRecord).not.toBeNull();
    expect(cp.vault.getSecret(standInRecord!.vaultScope, standInRecord!.vaultName)).toBe(realSecret);

    // 3. Goal Subgoals + Dated Progress Entries + no hardcoded +10%
    const goal = cp.goals.create({ title: "发布 Muse Local v1" });
    const addSubRes = await cp.app.request(`/api/goals/${goal.id}/subgoals`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "完成 M4 安全闭环" }),
    });
    expect(addSubRes.status).toBe(201);
    const sub1 = ((await addSubRes.json()) as { subgoal: { id: string } }).subgoal;
    await cp.app.request(`/api/goals/${goal.id}/subgoals`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "重建本机容器" }),
    });
    const toggleRes = await cp.app.request(
      `/api/goals/${goal.id}/subgoals/${sub1.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ completed: true }),
      },
    );
    expect(toggleRes.status).toBe(200);
    const toggledBody = (await toggleRes.json()) as {
      goal: { progress: number; subgoalCount: number; completedSubgoalCount: number };
    };
    expect(toggledBody.goal.progress).toBe(50);
    expect(toggledBody.goal.subgoalCount).toBe(2);
    expect(toggledBody.goal.completedSubgoalCount).toBe(1);

    const logProgRes = await cp.app.request(`/api/goals/${goal.id}/progress`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ entryDate: "2026-12-31", note: "完成半数子目标" }),
    });
    expect(logProgRes.status).toBe(201);

    // 4. Feed prompt & regenerate via HTTP
    const regenRes = await cp.app.request("/api/feed/regenerate", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ count: 1, topic: "M4 Release" }),
    });
    expect(regenRes.status).toBe(201);
    expect(regenRes.headers.get("cache-control")).toBe("no-store");
    const regenBody = (await regenRes.json()) as { generated: number; posts: Array<{ title: string }> };
    expect(regenBody.generated).toBe(1);
    expect(regenBody.posts[0]?.title).toBe("M4 Integration Briefing");

    // 5. Two-phase Forget: Sentinel gates forget_confirm as "ask"; HTTP confirm deletes pinned targets
    cp.memory.create({ category: "fact", content: "m4-ephemeral-secret-project roadmap" });
    const forgetConfirmTool = cp.tools.get("forget_confirm")!;
    const evalConfirm = cp.sentinel.evaluate(forgetConfirmTool.buildAction({ planId: "p1" }));
    expect(evalConfirm.effect).toBe("ask");

    const planRes = await cp.app.request("/api/forget/plans", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ query: "m4-ephemeral-secret-project" }),
    });
    expect(planRes.status).toBe(201);
    const { plan } = (await planRes.json()) as { plan: { id: string; totalCount: number } };
    expect(plan.totalCount).toBe(1);

    const confirmRes = await cp.app.request(`/api/forget/plans/${plan.id}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ expectedTotalCount: plan.totalCount }),
    });
    expect(confirmRes.status).toBe(200);
    const confirmed = (await confirmRes.json()) as { plan: { status: string; totalDeleted: number } };
    expect(confirmed.plan.status).toBe("confirmed");
    expect(confirmed.plan.totalDeleted).toBe(1);

    // 6. Self-improvement loops via HTTP
    cp.memory.create({ category: "fact", content: "Dup memory item for M4" });
    cp.memory.create({ category: "fact", content: "Dup memory item for M4" });
    cp.memory.create({ category: "contact", content: "Person: Alice Lin — Staff Systems Engineer" });
    const loopRes = await cp.app.request("/api/self-improvement/run", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ tasks: ["memory_consolidation", "people_dossiers", "skill_review"] }),
    });
    expect(loopRes.status).toBe(201);
    expect(loopRes.headers.get("cache-control")).toBe("no-store");
    const loopBody = (await loopRes.json()) as { run: { status: string } };
    expect(loopBody.run.status).toBe("completed");
    const dossierFile = await sandboxClient.readFile("people/alice-lin.md");
    expect(dossierFile.content).toContain("Alice Lin");

    // 7. muse_db allows querying safe M4 tables without exposing any secret
    const museDb = cp.tools.get("muse_db")!;
    const dbCheck = (await museDb.execute(
      { sql: "SELECT id, service_name, status, token_prefix FROM api_access_requests LIMIT 5" },
      toolCtx,
    )) as { rows: Array<{ service_name: string; status: string }> };
    expect(dbCheck.rows.some((r) => r.service_name === "GitHub API" && r.status === "fulfilled")).toBe(true);
    expect(JSON.stringify(dbCheck)).not.toContain(realSecret);

    // 8. Verify live MEMORY.md sync & Skills/MCP prompt catalog wiring through createControlPlane
    const syncedMemoryMd = cp.systemFiles.getCoreContentSync("MEMORY.md");
    expect(syncedMemoryMd).toContain("Alice Lin");
    const chatSendRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "Check available skills catalog" }),
    });
    expect(chatSendRes.status).toBe(201);
    const { run: catalogRun } = (await chatSendRes.json()) as { run: { id: string } };
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      const r = cp.chat.getRun(catalogRun.id);
      if (r && (r.status === "completed" || r.status === "failed")) break;
      await new Promise((res) => setTimeout(res, 20));
    }
    const sawSkillsPrompt = gateway.requests.some((req) =>
      req.messages.some(
        (m) =>
          m.role === "system" &&
          typeof m.content === "string" &&
          m.content.includes("muse-tools-playbook") &&
          m.content.includes("mcp-and-connectors"),
      ),
    );
    expect(sawSkillsPrompt).toBe(true);

    // 9. DataControls.resetAll() revokes API access Vault secrets + wipes M4 tables cleanly
    const resetRes = await cp.dataControls.resetAll();
    expect(resetRes.reset).toBe(true);
    expect(cp.apiAccess.list()).toHaveLength(0);
    expect(cp.forget.listPlans()).toHaveLength(0);
    expect(cp.selfImprovement.listRuns()).toHaveLength(0);
    expect(cp.vault.getSecret(standInRecord!.vaultScope, standInRecord!.vaultName)).toBeNull();
    expect(cp.systemFiles.getCoreContentSync("MEMORY.md")).not.toContain("Alice Lin");
  });
});
