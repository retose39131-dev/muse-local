import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import { z } from "zod";
import {
  AgentToolRegistry, ToolExecutionError, type AgentTool, type AgentToolContext,
} from "../src/agent/tools.js";
import {
  ToolNamespaceCatalog, classifyToolNamespace, createToolNamespaceTools,
} from "../src/agent/tool-namespaces.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { SkillsService } from "../src/skills/service.js";
import { createSkillsAndDiscoveryTools } from "../src/skills/tools.js";

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function createRealSandbox(): Promise<{ workspace: SandboxWorkspace; client: SandboxClientLike }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "muse-m1-skills-"));
  tempDirs.push(dir);
  const workspace = new SandboxWorkspace({ root: dir });
  const client: SandboxClientLike = {
    isConfigured: () => true,
    health: async () => ({ ok: true, health: { status: "ok", service: "muse-sandbox", version: "test" }, latencyMs: 0 }),
    readFile: (p, o) => workspace.readFile(p, o),
    writeFile: (p, c, o) => workspace.writeFile(p, c, o),
    glob: (pat, dirPath, o) => workspace.glob(pat, dirPath, o),
    listDirectory: (d, o) => workspace.listDirectory(d, o),
    runShell: (cmd, o) => workspace.runShell(cmd, o),
    publishArtifact: (id, s, o) => workspace.publishArtifact(id, s, o),
    readArtifact: (id, o) => workspace.readArtifact(id, o),
    deleteArtifact: (id, o) => workspace.deleteArtifact(id, o),
    resetWorkspace: (o) => workspace.resetWorkspace(o),
  };
  return { workspace, client };
}

function makeTool(name: string): AgentTool {
  return {
    name,
    description: `Tool ${name}`,
    paramsSchema: z.object({ input: z.string().optional() }),
    buildAction: (params) => ({ kind: "tool", target: "agent", method: name, access: "read", params }),
    execute: async () => ({ ok: true, name }),
  };
}

function makeContext(runId = "run-1"): AgentToolContext {
  return { runId, threadId: "thread-1", toolCallId: "tc-1", signal: new AbortController().signal };
}

describe("ToolNamespaceCatalog & load_tool_namespace", () => {
  it("classifies every Muse tool domain deterministically", () => {
    const cases: Array<[string, string]> = [
      ["present_options", "core"], ["spawn_subagent", "core"], ["todo_write", "core"],
      ["todo_read", "core"], ["nothing_to_do", "core"], ["muse_nothing_to_do", "core"],
      ["react_to_user_message", "core"], ["muse_react_to_user_message", "core"],
      ["load_tool_namespace", "core"], ["tool_search_load_tool_namespace", "core"],
      ["skill_search", "core"], ["read_skill", "core"], ["connector_search", "core"],
      ["sandbox_read_file", "sandbox"], ["muse_edit", "sandbox"], ["browser_navigate", "browser"],
      ["web_search", "web"], ["web_fetch", "web"], ["create_side_chat", "threads"],
      ["list_threads", "threads"], ["post_to_thread", "threads"], ["update_thread", "threads"],
      ["read_thread_messages", "threads"], ["chat_read_messages", "threads"],
      ["memory_search", "memory"], ["read_system_file", "system_files"],
      ["publish_artifact", "artifacts"], ["create_space", "artifacts"], ["create_document", "artifacts"],
      ["create_goal", "goals"], ["publish_feed_post", "feed"], ["create_idea", "ideas"],
      ["routine_create", "routines"], ["create_reminder", "routines"], ["cron_status", "routines"],
      ["event_hook_dry_run", "hooks"], ["hooks_list", "hooks"],
      ["gmail_list_messages", "google"], ["calendar_create_event", "google"],
      ["mcp_notion_create_goal", "mcp"], ["muse_db", "diagnostics"],
    ];
    for (const [toolName, expected] of cases) {
      expect(classifyToolNamespace(toolName), toolName).toBe(expected);
    }
  });

  it("preserves full descriptors by default and lazy-loads deferred namespaces per run with LRU + clearRun", () => {
    const registry = new AgentToolRegistry([
      makeTool("present_options"), makeTool("sandbox_read_file"), makeTool("web_search"),
      makeTool("list_threads"), makeTool("memory_search"), makeTool("browser_navigate"),
      makeTool("create_space"), makeTool("gmail_list_messages"), makeTool("muse_db"),
    ]);
    const catalog = new ToolNamespaceCatalog(registry, { maxTrackedRuns: 2 });

    expect(catalog.descriptorsForRun("run-a")).toHaveLength(9);
    expect(catalog.descriptorsForRun("run-a", { deferredMode: true }).map((d) => d.name)).toEqual([
      "present_options", "sandbox_read_file", "web_search", "list_threads", "memory_search",
    ]);

    const listed = catalog.listNamespaces();
    expect(listed.find((n) => n.namespace === "browser")).toMatchObject({
      deferred: true, toolCount: 1, toolNames: ["browser_navigate"],
    });
    expect(listed.find((n) => n.namespace === "mcp")).toBeUndefined();
    expect(catalog.formatNamespaceSummary()).toContain("browser");
    expect(catalog.formatNamespaceSummary()).not.toContain("sandbox");

    const loaded = catalog.loadNamespace("browser", "run-a");
    expect(loaded[0]).toMatchObject({ name: "browser_navigate" });
    expect(loaded[0]?.inputSchema).toBeDefined();
    expect(catalog.descriptorsForRun("run-a", { deferredMode: true }).map((d) => d.name)).toContain("browser_navigate");
    expect(catalog.descriptorsForRun("run-b", { deferredMode: true }).map((d) => d.name)).not.toContain("browser_navigate");

    catalog.loadNamespace("google", "run-b");
    catalog.loadNamespace("artifacts", "run-a"); // refresh run-a in LRU so run-b is oldest
    catalog.loadNamespace("diagnostics", "run-c"); // evicts run-b
    expect(catalog.descriptorsForRun("run-b", { deferredMode: true }).map((d) => d.name)).not.toContain("gmail_list_messages");
    expect(catalog.descriptorsForRun("run-a", { deferredMode: true }).map((d) => d.name)).toContain("create_space");

    catalog.clearRun("run-a");
    expect(catalog.descriptorsForRun("run-a", { deferredMode: true }).map((d) => d.name)).not.toContain("create_space");
    expect(() => catalog.loadNamespace("unknown_ns", "run-c")).toThrow(/Unknown tool namespace/i);
  });

  it("exposes load_tool_namespace and alias with Sentinel action and run-scoped loading", async () => {
    const registry = new AgentToolRegistry([makeTool("create_space"), makeTool("update_artifact")]);
    const catalog = new ToolNamespaceCatalog(registry);
    const tools = createToolNamespaceTools(catalog);
    for (const tool of tools) registry.register(tool);

    const primary = tools.find((t) => t.name === "load_tool_namespace")!;
    const alias = tools.find((t) => t.name === "tool_search_load_tool_namespace")!;
    expect(primary.buildAction({ namespace: "artifacts" })).toEqual({
      kind: "tool", target: "agent", method: "load_tool_namespace", access: "read",
      params: { namespace: "artifacts" },
    });

    const listed = (await primary.execute({ namespace: "list" }, makeContext("run-tool"))) as {
      namespaces: Array<{ namespace: string }>;
    };
    expect(listed.namespaces.map((n) => n.namespace)).toContain("artifacts");

    const loaded = (await alias.execute({ namespace: "artifacts" }, makeContext("run-tool"))) as {
      namespace: string; tools: Array<{ name: string; inputSchema?: unknown }>;
    };
    expect(loaded.namespace).toBe("artifacts");
    expect(loaded.tools.map((t) => t.name)).toEqual(["create_space", "update_artifact"]);
    expect(loaded.tools[0]?.inputSchema).toBeDefined();
    expect(catalog.descriptorsForRun("run-tool", { deferredMode: true }).map((d) => d.name)).toContain("create_space");
    await expect(primary.execute({ namespace: "nope" }, makeContext("run-tool"))).rejects.toThrow(ToolExecutionError);
  });
});

describe("SkillsService (built-in + Sandbox custom skills)", () => {
  it("ships all 5 built-in skills with actionable protocols and ranked search", async () => {
    const service = new SkillsService();
    const list = await service.list();
    expect(list.map((s) => s.id)).toEqual([
      "wide-research", "skill-creator", "event-hook-scripting", "muse-db-guide", "artifacts-and-spaces",
    ]);

    const wide = (await service.read("wide-research"))!;
    expect(wide.content).toContain("spawn_subagent");
    expect(wide.content).toContain("success_count");
    expect((await service.read("skill-creator"))!.content).toContain("custom-skills/<slug>/SKILL.md");

    const hookSkill = (await service.read("event-hook-scripting"))!;
    expect(hookSkill).toMatchObject({ id: "event-hook-scripting", source: "builtin" });
    for (const token of ["MUSE_HOOK_STATE_FILE", "MUSE_HOOK_DRY_RUN", "event_hook_dry_run"]) {
      expect(hookSkill.content).toContain(token);
    }
    expect(hookSkill.content).toMatch(/WBI/i);

    const dbSkill = (await service.read("muse-db-guide"))!;
    for (const token of ["event_hooks", "thread_todos", "muse_db"]) {
      expect(dbSkill.content).toContain(token);
    }
    const spaceSkill = (await service.read("artifacts-and-spaces"))!;
    for (const token of ["window.museSpace", "create_space", "create_document"]) {
      expect(spaceSkill.content).toContain(token);
    }

    expect((await service.search("WBI dry run hook", 3))[0]?.id).toBe("event-hook-scripting");
    expect(await service.read("does-not-exist")).toBeNull();
  });

  it("discovers custom skills with YAML frontmatter, overrides built-ins, enforces 20/64KB bounds, and never throws on errors", async () => {
    const { workspace, client } = await createRealSandbox();
    const service = new SkillsService({ sandboxClient: client });
    expect((await service.list()).every((s) => s.source === "builtin")).toBe(true);

    await workspace.writeFile(
      "custom-skills/bilibili-watcher/SKILL.md",
      "---\nname: Bilibili Watcher\ndescription: Monitor Bilibili channels with signed WBI queries\ntags: [bilibili, video, wbi]\nlearned: true\n---\n# Bilibili Watcher\nUse hooks/scripts/bilibili.mjs.",
    );
    await workspace.writeFile(
      "custom-skills/wide-research/SKILL.md",
      "---\nname: Custom Wide Research\ndescription: Tailored research playbook\ntags:\n  - research\n  - custom\n---\nCustom research override body.",
    );

    expect(await service.read("bilibili-watcher")).toMatchObject({
      id: "bilibili-watcher", name: "Bilibili Watcher", source: "custom",
      path: "custom-skills/bilibili-watcher/SKILL.md", tags: ["bilibili", "video", "wbi"], learned: true,
    });
    expect(await service.read("wide-research")).toMatchObject({
      source: "custom", tags: ["research", "custom"],
    });
    expect((await service.search("bilibili", 5))[0]?.id).toBe("bilibili-watcher");

    for (let i = 0; i < 23; i++) {
      const slug = `bulk-${String(i).padStart(2, "0")}`;
      const body = i === 0 ? "A".repeat(70_000) : `Skill ${i}`;
      await workspace.writeFile(`custom-skills/${slug}/SKILL.md`, `---\nname: ${slug}\n---\n${body}`);
    }
    expect((await service.list()).filter((s) => s.source === "custom")).toHaveLength(20);
    expect(Buffer.byteLength((await service.read("bulk-00"))!.content, "utf8")).toBeLessThanOrEqual(64 * 1024);

    const broken: SandboxClientLike = { ...client, glob: async () => { throw new Error("offline"); } };
    expect(await new SkillsService({ sandboxClient: broken }).list()).toHaveLength(5);
  });
});

describe("createSkillsAndDiscoveryTools", () => {
  it("exposes skill_search, read_skill, connector_search and aliases with Sentinel actions and unified discovery", async () => {
    const { workspace, client } = await createRealSandbox();
    await workspace.writeFile("custom-connectors/linear/README.md", "# Linear\nQuery Linear issues via GraphQL.");
    await workspace.writeFile("custom-connectors/stripe/SKILL.md", "---\nname: Stripe Billing\ndescription: Inspect invoices\n---\nStand-in token.");

    const connectorsStub = {
      getStatus: () => ({
        id: "google_workspace" as const, name: "Google Workspace", configured: true, connected: true,
        needsReauth: false, status: "connected" as const, clientIdMasked: "••••1234",
        redirectUri: "http://127.0.0.1/callback", accountEmail: "owner@example.com", scopes: [],
        connectedAt: "2026-01-01T00:00:00.000Z", accessTokenExpiresAt: null, lastRefreshAt: null, lastError: null,
      }),
    };
    const mcpStub = {
      listServers: () => [{
        id: "srv-notion", name: "Notion Docs", transport: "http" as const, url: "https://mcp.notion.example/mcp",
        command: null, args: [], headerNames: [], envNames: [], enabled: true, status: "connected" as const,
        lastError: null, serverName: "notion", serverVersion: "1.0.0", protocolVersion: "2025-03-26",
        restartCount: 0, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        tools: [{
          id: "t-1", serverId: "srv-notion", name: "search_pages", agentToolName: "mcp_notion_search_pages",
          description: "Search Notion pages", inputSchema: {}, annotations: null, readOnly: true,
          defaultEffect: "allow" as const, effect: "allow" as const, policyId: null, isOverride: false,
          discoveredAt: "2026-01-01T00:00:00.000Z",
        }],
      }],
    };

    const tools = createSkillsAndDiscoveryTools({
      skills: new SkillsService({ sandboxClient: client }),
      connectors: connectorsStub, mcp: mcpStub, sandboxClient: client,
    });
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect([...byName.keys()]).toEqual([
      "skill_search", "muse_skill_search", "read_skill", "muse_read_skill",
      "connector_search", "muse_connector_search",
    ]);

    for (const [toolName, method] of [
      ["skill_search", "skill_search"], ["muse_skill_search", "skill_search"],
      ["read_skill", "read_skill"], ["muse_read_skill", "read_skill"],
      ["connector_search", "connector_search"], ["muse_connector_search", "connector_search"],
    ] as const) {
      expect(byName.get(toolName)!.buildAction({ query: "x" })).toEqual({
        kind: "tool", target: "agent", method, access: "read", params: { query: "x" },
      });
    }

    const searched = (await byName.get("muse_skill_search")!.execute({ query: "museSpace", limit: 2 }, makeContext())) as {
      count: number; skills: Array<{ id: string }>;
    };
    expect(searched).toMatchObject({ count: 1, skills: [expect.objectContaining({ id: "artifacts-and-spaces" })] });

    expect(await byName.get("read_skill")!.execute({ name: "Muse DB Read-Only Diagnostics Guide" }, makeContext())).toMatchObject({
      id: "muse-db-guide",
    });
    await expect(byName.get("read_skill")!.execute({}, makeContext())).rejects.toThrow(ToolExecutionError);
    await expect(byName.get("muse_read_skill")!.execute({ skillId: "missing" }, makeContext())).rejects.toThrow(ToolExecutionError);

    const allConnectors = (await byName.get("connector_search")!.execute({}, makeContext())) as {
      count: number; connectors: Array<{ id: string; kind: string; tools: string[]; accountEmail?: string | null }>;
    };
    expect(allConnectors.count).toBe(4);
    const google = allConnectors.connectors.find((c) => c.kind === "google_workspace")!;
    expect(google.accountEmail).toBe("owner@example.com");
    expect(google.tools).toEqual(expect.arrayContaining(["gmail_list_messages", "calendar_create_event"]));
    expect(allConnectors.connectors.find((c) => c.id === "srv-notion")?.tools).toEqual(["mcp_notion_search_pages"]);
    expect(allConnectors.connectors.map((c) => c.id)).toEqual(expect.arrayContaining(["linear", "stripe"]));

    const filtered = (await byName.get("muse_connector_search")!.execute({ query: "notion" }, makeContext())) as {
      count: number; connectors: Array<{ id: string }>;
    };
    expect(filtered).toMatchObject({ count: 1, connectors: [expect.objectContaining({ id: "srv-notion" })] });

    const minimal = createSkillsAndDiscoveryTools({ skills: new SkillsService() });
    expect(await minimal.find((t) => t.name === "connector_search")!.execute({}, makeContext())).toEqual({
      query: "", count: 0, connectors: [],
    });
  });
});
