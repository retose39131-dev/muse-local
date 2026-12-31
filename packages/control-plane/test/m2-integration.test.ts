import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import { MAIN_THREAD_ID, type RealtimeServerEvent } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { createTempDir, TEST_MASTER_KEY } from "./helpers.js";
import { ScriptedLlmGateway, streamText, streamToolCalls } from "./scripted-gateway.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

function createWorkspaceSandbox(root: string): SandboxClientLike {
  const workspace = new SandboxWorkspace({ root });
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    }),
    readFile: (p, o) => workspace.readFile(p, o),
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
  };
}

async function setupOwnerSession(cp: ControlPlane): Promise<string> {
  const setupRes = await cp.app.request("/api/auth/setup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "m2-integration-password-123" }),
  });
  expect(setupRes.status).toBe(201);
  const cookie = setupRes.headers.get("set-cookie");
  expect(cookie).toBeTruthy();
  return cookie!.split(";")[0]!;
}

async function waitForTerminalRun(cp: ControlPlane, runId: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = cp.chat.getRun(runId);
    if (run && (run.status === "completed" || run.status === "failed" || run.status === "cancelled")) {
      return run;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for run ${runId}`);
}

describe("Milestone 2 Control Plane end-to-end integration", () => {
  it("runs fullstack Space creation, artifact_invoke_action, spaces_actions ledger, muse_db, inline widget, ui_sidebar persistence, and cleanup", async () => {
    const temp = await createTempDir("muse-m2-integration-");
    const sandboxDir = path.join(temp.dir, "sandbox");
    await fs.mkdir(sandboxDir, { recursive: true });
    const dataDir = path.join(temp.dir, "data");
    const sandboxClient = createWorkspaceSandbox(sandboxDir);

    let createdSpaceId = "";
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      // Step 1: Agent creates fullstack Space + second Space + inline widget
      streamToolCalls([
        {
          id: "tc-space-1",
          name: "artifact_create_web_fullstack",
          input: {
            title: "联动版 Muse 3D 房间",
            html: "<!doctype html><html><body><h1 id='status'>Idle</h1></body></html>",
            schemaSql:
              "CREATE TABLE room_events (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, activity TEXT NOT NULL, expires_at TEXT NOT NULL);",
            initialState: { activity: "idle", label: "初始化完成" },
            icon: "home",
            actions: [
              {
                name: "report_completion",
                description: "Update the 3D room banner and log an activity event",
                code: `
                  const label = String(input.label || "完成");
                  const activity = String(input.activity || "relax");
                  const expiresAt = String(input.expiresAt || "2026-12-27T00:51:50.427Z");
                  await ctx.db.run("INSERT INTO room_events (label, activity, expires_at) VALUES (?, ?, ?)", [label, activity, expiresAt]);
                  await ctx.state.patch({ label, activity, expiresAt });
                  return { ok: true, label, activity, expiresAt };
                `,
              },
              {
                name: "list_events",
                description: "Read persisted room events from app.db",
                code: `
                  const rows = await ctx.db.query("SELECT label, activity, expires_at FROM room_events ORDER BY id ASC");
                  return { events: rows };
                `,
              },
            ],
          },
        },
        {
          id: "tc-space-2",
          name: "create_space",
          input: {
            title: "专注看板",
            html: "<!doctype html><html><body><p>Focus Board</p></body></html>",
          },
        },
        {
          id: "tc-widget-1",
          name: "widget_create_html_widget",
          input: {
            title: "房间状态快览",
            caption: "实时联动摘要",
            height: 260,
            html: "<!doctype html><html><body><div>Room Ready</div></body></html>",
          },
        },
      ]),
    );
    gateway.enqueue(
      // Step 2: Once created, inspect artifactId dynamically from tool result via gateway callback
      (request) => {
        const toolResults = request.messages.filter((m) => m.role === "tool");
        const firstRaw = JSON.parse(
          typeof toolResults[0]!.content === "string"
            ? toolResults[0]!.content
            : "{}",
        ) as { artifact?: { id: string }; result?: { artifact?: { id: string } } };
        const secondRaw = JSON.parse(
          typeof toolResults[1]!.content === "string"
            ? toolResults[1]!.content
            : "{}",
        ) as { id?: string; result?: { id?: string } };
        createdSpaceId =
          firstRaw.artifact?.id ?? firstRaw.result?.artifact?.id ?? "";
        const secondSpaceId = secondRaw.id ?? secondRaw.result?.id ?? "";
        return streamToolCalls([
          {
            id: "tc-invoke",
            name: "artifact_invoke_action",
            input: {
              artifactId: createdSpaceId,
              action: "report_completion",
              input: {
                label: "联动版房间已交付，旧静态版已删除",
                activity: "relax",
                expiresAt: "2026-12-27T00:51:50.427Z",
              },
            },
          },
          {
            id: "tc-sidebar",
            name: "ui_sidebar",
            input: {
              action: "reorder",
              order: [secondSpaceId, createdSpaceId],
            },
          },
          {
            id: "tc-db",
            name: "muse_db",
            input: {
              sql: "SELECT action, caller, status FROM spaces_actions ORDER BY created_at DESC LIMIT 5",
            },
          },
        ])(request);
      },
    );
    gateway.enqueue(
      streamText([
        "联动版 Muse 3D 房间已创建并触发 report_completion 动作，同时生成了行内状态卡片并完成侧边栏排序。",
      ]),
    );

    const cp = createControlPlane({
      dataDir,
      masterKey: TEST_MASTER_KEY,
      sandboxClient,
      llmGateway: gateway,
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
    cp.models.setProviderKey("openai", "sk-test-m2-key");

    // Capture realtime broadcasts
    const events: RealtimeServerEvent[] = [];
    const origBroadcast = cp.realtime.broadcast.bind(cp.realtime);
    cp.realtime.broadcast = (event) => {
      events.push(event);
      origBroadcast(event);
    };

    const sendRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "建一个联动版 Muse 3D 房间并上报完成状态" }),
    });
    expect(sendRes.status).toBe(201);
    const { run } = (await sendRes.json()) as { run: { id: string } };
    const finalRun = await waitForTerminalRun(cp, run.id);
    expect(finalRun.status).toBe("completed");
    expect(createdSpaceId).toBeTruthy();

    // 1. Artifact list carries runtimeKind + actions (without source code!) + persisted sortOrder
    const artListRes = await cp.app.request("/api/artifacts", { headers: { cookie } });
    expect(artListRes.status).toBe(200);
    const { artifacts } = (await artListRes.json()) as {
      artifacts: Array<{
        id: string;
        title: string;
        runtimeKind?: string;
        sortOrder?: number;
        actions?: Array<{ name: string; code?: string }>;
      }>;
    };
    const roomSpace = artifacts.find((a) => a.id === createdSpaceId)!;
    const boardSpace = artifacts.find((a) => a.title === "专注看板")!;
    expect(roomSpace.runtimeKind).toBe("fullstack");
    expect(roomSpace.actions?.map((a) => a.name)).toEqual(["report_completion", "list_events"]);
    expect(roomSpace.actions?.[0]?.code).toBeUndefined();
    expect(boardSpace.sortOrder).toBe(0);
    expect(roomSpace.sortOrder).toBe(1);

    // 2. Live state & HTTP action invocation read back persisted app.db rows
    const stateRes = await cp.app.request(`/api/artifacts/${createdSpaceId}/state`, {
      headers: { cookie },
    });
    expect(stateRes.status).toBe(200);
    const stateBody = (await stateRes.json()) as { state: Record<string, unknown> };
    expect(stateBody.state).toMatchObject({
      label: "联动版房间已交付，旧静态版已删除",
      activity: "relax",
      expiresAt: "2026-12-27T00:51:50.427Z",
    });

    const httpInvokeRes = await cp.app.request(
      `/api/artifacts/${createdSpaceId}/actions/list_events`,
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ input: {}, caller: "space_ui" }),
      },
    );
    expect(httpInvokeRes.status).toBe(200);
    expect(httpInvokeRes.headers.get("cache-control")).toBe("no-store");
    const httpInvokeBody = (await httpInvokeRes.json()) as {
      ok: boolean;
      result: { events: Array<{ label: string; activity: string }> };
    };
    expect(httpInvokeBody.ok).toBe(true);
    expect(httpInvokeBody.result.events).toHaveLength(1);
    expect(httpInvokeBody.result.events[0]!.activity).toBe("relax");

    // 3. Realtime hub emitted space.action.invoked (carrying state, without double-broadcasting space.state.updated) and widget.created
    const invokedEvt = events.find(
      (e) =>
        e.type === "space.action.invoked" &&
        e.artifactId === createdSpaceId &&
        e.action === "report_completion",
    );
    expect(invokedEvt).toBeDefined();
    if (invokedEvt?.type === "space.action.invoked") {
      expect(invokedEvt.state).toMatchObject({
        label: "联动版房间已交付，旧静态版已删除",
        activity: "relax",
      });
    }
    expect(
      events.some((e) => e.type === "space.state.updated" && e.artifactId === createdSpaceId),
    ).toBe(false);
    expect(events.some((e) => e.type === "widget.created")).toBe(true);

    // 4. MainChatStateResponse includes inline widgets + widget routes enforce no-store & delete
    const threadRes = await cp.app.request(`/api/threads/${MAIN_THREAD_ID}`, {
      headers: { cookie },
    });
    expect(threadRes.status).toBe(200);
    const threadBody = (await threadRes.json()) as {
      widgets?: Array<{ id: string; title: string; runId: string | null; height: number }>;
    };
    expect(threadBody.widgets).toHaveLength(1);
    expect(threadBody.widgets![0]).toMatchObject({
      title: "房间状态快览",
      runId: run.id,
      height: 260,
    });
    const widgetId = threadBody.widgets![0]!.id;

    const delWidgetRes = await cp.app.request(`/api/widgets/${widgetId}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(delWidgetRes.status).toBe(204);

    // 5. Persistence across Control Plane restart
    cp.close();
    const cp2 = createControlPlane({
      dataDir,
      masterKey: TEST_MASTER_KEY,
      sandboxClient,
      routineSweepIntervalMs: 0,
      eventHookSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
      approvalSweepIntervalMs: 0,
    });
    cleanups[cleanups.length - 1] = async () => {
      cp2.close();
      await temp.cleanup();
    };
    const restartedSpaces = cp2.artifacts.list();
    const restartedBoard = restartedSpaces.find((a) => a.id === boardSpace.id)!;
    const restartedRoom = restartedSpaces.find((a) => a.id === createdSpaceId)!;
    expect(restartedBoard.sortOrder).toBe(0);
    expect(restartedRoom.sortOrder).toBe(1);
    expect(restartedRoom.runtimeKind).toBe("fullstack");

    // 6. Deleting Space cleans up app.db dir + cascades space_definitions & spaces_actions
    const spaceDir = path.join(dataDir, "spaces", createdSpaceId);
    await expect(fs.stat(path.join(spaceDir, "app.db"))).resolves.toBeTruthy();
    await cp2.artifacts.delete(createdSpaceId);
    await expect(fs.stat(spaceDir)).rejects.toThrow();
    expect(cp2.spaceRuntime.getDefinition(createdSpaceId)).toBeNull();
  });
});
