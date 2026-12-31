import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  MainChatStateResponse,
  MemoryImportResponse,
  MemoryListResponse,
  MemoryResponse,
  MemorySettingsResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-02-01T09:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  const key = await fetch(
    `${server.url}/api/settings/models/providers/anthropic`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
    },
  );
  expect(key.status).toBe(200);
  const route = await fetch(
    `${server.url}/api/settings/models/routes/reasoning`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      }),
    },
  );
  expect(route.status).toBe(200);
  return { cp, server, cookie, gateway };
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function createMemory(
  harness: Harness,
  body: Record<string, unknown>,
): Promise<MemoryResponse["memory"]> {
  const response = await fetch(`${harness.server.url}/api/memories`, {
    method: "POST",
    headers: {
      cookie: harness.cookie,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await readJson<MemoryResponse>(response)).memory;
}

async function listMemories(
  harness: Harness,
  query = "",
): Promise<MemoryListResponse["memories"]> {
  const response = await fetch(
    `${harness.server.url}/api/memories${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return (await readJson<MemoryListResponse>(response)).memories;
}

async function deleteMemory(harness: Harness, id: number): Promise<void> {
  const response = await fetch(
    `${harness.server.url}/api/memories/${id}`,
    { method: "DELETE", headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(204);
}

async function sendAndComplete(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  harness.gateway.enqueue(streamText(["Noted."]));
  const response = await fetch(
    `${harness.server.url}/api/threads/main/messages`,
    {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  const body = await readJson<SendMessageResponse>(response);
  await waitUntil(async () => {
    const stateResponse = await fetch(
      `${harness.server.url}/api/threads/main`,
      { headers: { cookie: harness.cookie } },
    );
    const state = await readJson<MainChatStateResponse>(stateResponse);
    return state.latestRun?.id === body.run.id &&
      state.latestRun.status === "completed"
      ? state
      : null;
  });
  await harness.cp.memory.waitForIdle();
  return body;
}

function reasoningRequest(harness: Harness, index: number) {
  const request = harness.gateway.requests[index];
  if (!request) throw new Error(`Missing reasoning request ${index}`);
  return request;
}

describe("structured Memory management, retrieval, extraction and portability", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("memory");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("retrieves pinned core profile and FTS5-relevant memories into reasoning and supports CRUD filters", async () => {
    harness = await createHarness(temp);
    const pinned = await createMemory(harness, {
      content: "Owner is vegetarian and prefers plant-based meals.",
      category: "preference",
      pinned: true,
      sourceThreadId: "main",
    });
    const coffee = await createMemory(harness, {
      content: "Owner orders an oat milk flat white coffee every morning.",
      category: "preference",
      sourceThreadId: "main",
    });
    const passport = await createMemory(harness, {
      content: "Owner's passport expires in 2031.",
      category: "fact",
    });

    await sendAndComplete(harness, "Recommend a coffee shop for breakfast");

    const request = reasoningRequest(harness, 0);
    const system = request.messages[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain("Owner is vegetarian");
    expect(system?.content).toContain("oat milk flat white coffee");
    expect(system?.content).not.toContain("passport expires");
    expect(request.messages.at(-1)).toMatchObject({
      role: "user",
      content: "Recommend a coffee shop for breakfast",
    });

    const all = await listMemories(harness);
    expect(all).toHaveLength(3);
    expect(all[0]).toMatchObject({
      id: pinned.id,
      category: "preference",
      pinned: true,
      sourceThreadId: "main",
    });
    expect(all.some((memory) => memory.id === coffee.id)).toBe(true);
    expect(all.some((memory) => memory.id === passport.id)).toBe(true);
    expect(all.every((memory) => memory.updatedAt === "2026-02-01T09:00:00.000Z")).toBe(true);

    const filtered = await listMemories(
      harness,
      `?category=preference&q=${encodeURIComponent("oat milk")}`,
    );
    expect(filtered.map((memory) => memory.id)).toEqual([coffee.id]);

    const updatedResponse = await fetch(
      `${harness.server.url}/api/memories/${coffee.id}`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          content: "Owner drinks an oat flat white every morning.",
          category: "preference",
          pinned: true,
        }),
      },
    );
    expect(updatedResponse.status).toBe(200);
    const updated = await readJson<MemoryResponse>(updatedResponse);
    expect(updated.memory).toMatchObject({
      id: coffee.id,
      content: "Owner drinks an oat flat white every morning.",
      pinned: true,
    });
  });

  it("distills candidates after a Run with background dedupe/merge and respects the auto-extract toggle", async () => {
    harness = await createHarness(temp);
    const initialSettingsResponse = await fetch(
      `${harness.server.url}/api/settings/memory`,
      { headers: { cookie: harness.cookie } },
    );
    expect(initialSettingsResponse.status).toBe(200);
    const initialSettings = await readJson<MemorySettingsResponse>(
      initialSettingsResponse,
    );
    expect(initialSettings.autoExtract).toBe(true);
    expect(initialSettings.embedding.configured).toBe(false);

    const existing = await createMemory(harness, {
      content: "Owner prefers window seats.",
      category: "preference",
    });
    harness.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          { content: "Owner prefers window seats.", category: "preference" },
          {
            content: "Owner prefers window seats on long-haul flights.",
            category: "preference",
          },
          { content: "Owner's dog is named Mochi.", category: "fact" },
          { content: "Owner's dog is named Mochi.", category: "fact" },
        ]),
      ]),
    );

    const firstRun = await sendAndComplete(
      harness,
      "Book me a window seat for my next flight and remember my dog Mochi.",
    );
    expect(harness.gateway.memoryRequests).toHaveLength(1);
    expect(harness.gateway.memoryRequests[0]).toMatchObject({
      role: "memory",
      threadId: "main",
      runId: firstRun.run.id,
    });

    const afterExtraction = await listMemories(harness);
    expect(afterExtraction).toHaveLength(2);
    const merged = afterExtraction.find((memory) => memory.id === existing.id);
    expect(merged?.content).toBe(
      "Owner prefers window seats on long-haul flights.",
    );
    const dog = afterExtraction.find((memory) =>
      memory.content.includes("Mochi"),
    );
    expect(dog).toMatchObject({
      category: "fact",
      pinned: false,
      sourceThreadId: "main",
      sourceRunId: firstRun.run.id,
    });

    const disableResponse = await fetch(
      `${harness.server.url}/api/settings/memory`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ autoExtract: false }),
      },
    );
    expect(disableResponse.status).toBe(200);
    expect(
      (await readJson<MemorySettingsResponse>(disableResponse)).autoExtract,
    ).toBe(false);

    harness.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          { content: "Owner now lives in Lisbon.", category: "fact" },
        ]),
      ]),
    );
    await sendAndComplete(harness, "I moved to Lisbon last week.");
    expect(harness.gateway.memoryRequests).toHaveLength(1);
    expect(await listMemories(harness)).toHaveLength(2);

    const reenable = await fetch(`${harness.server.url}/api/settings/memory`, {
      method: "PUT",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ autoExtract: true }),
    });
    expect(reenable.status).toBe(200);
    harness.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          { content: "Owner now lives in Lisbon.", category: "fact" },
        ]),
      ]),
    );
    await sendAndComplete(harness, "I live in Lisbon.");
    expect(harness.gateway.memoryRequests).toHaveLength(2);
    expect(
      (await listMemories(harness)).some((memory) =>
        memory.content.includes("Lisbon"),
      ),
    ).toBe(true);
  });

  it("hard-deletes forgotten memories from listings, FTS5 and future retrieval injection", async () => {
    harness = await createHarness(temp);
    const allergy = await createMemory(harness, {
      content: "Owner is allergic to peanuts and tree nuts.",
      category: "fact",
    });

    await sendAndComplete(harness, "Is peanut butter safe for my peanut allergy?");
    expect(reasoningRequest(harness, 0).messages[0]?.content).toContain(
      "allergic to peanuts",
    );

    await deleteMemory(harness, allergy.id);
    expect(await listMemories(harness)).toHaveLength(0);
    const ftsCount = harness.cp.sqlite
      .prepare(
        "SELECT count(*) AS count FROM memories_fts WHERE memories_fts MATCH ?",
      )
      .get('"peanut"*') as { count: number };
    expect(ftsCount.count).toBe(0);
    const tableCount = harness.cp.sqlite
      .prepare("SELECT count(*) AS count FROM memories")
      .get() as { count: number };
    expect(tableCount.count).toBe(0);

    await sendAndComplete(harness, "Is peanut butter safe for my peanut allergy?");
    const secondRequest = reasoningRequest(harness, 1);
    expect(
      secondRequest.messages.some(
        (message) =>
          message.role === "system" &&
          message.content.includes("allergic to peanuts"),
      ),
    ).toBe(false);
  });

  it("exports and imports the whole library as lossless Markdown", async () => {
    harness = await createHarness(temp);
    await createMemory(harness, {
      content: "Owner prefers concise replies.",
      category: "preference",
      pinned: true,
      sourceThreadId: "main",
    });
    await createMemory(harness, {
      content: "Line one\nLine two about a project deadline.",
      category: "goal",
      sourceThreadId: "main",
    });
    await createMemory(harness, {
      content: "Dentist is Dr. Silva.",
      category: "contact",
    });

    const exportResponse = await fetch(
      `${harness.server.url}/api/memories/export`,
      { headers: { cookie: harness.cookie } },
    );
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers.get("content-type")).toContain(
      "text/markdown",
    );
    const markdown = await exportResponse.text();
    expect(markdown).toContain("# Muse Memory");
    expect(markdown).toContain("<!-- muse-memory:start -->");
    expect(markdown).toContain("Line one\nLine two about a project deadline.");

    for (const memory of await listMemories(harness)) {
      await deleteMemory(harness, memory.id);
    }
    expect(await listMemories(harness)).toHaveLength(0);

    const importResponse = await fetch(
      `${harness.server.url}/api/memories/import`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ markdown, replace: true }),
      },
    );
    expect(importResponse.status).toBe(200);
    const imported = await readJson<MemoryImportResponse>(importResponse);
    expect(imported).toEqual({ imported: 3, skipped: 0, total: 3 });

    const restored = await listMemories(harness);
    expect(restored).toHaveLength(3);
    expect(restored.find((m) => m.content.includes("concise"))).toMatchObject({
      category: "preference",
      pinned: true,
      sourceThreadId: "main",
    });
    expect(restored.find((m) => m.content.includes("Line one"))).toMatchObject({
      category: "goal",
      content: "Line one\nLine two about a project deadline.",
      sourceThreadId: "main",
    });
    expect(restored.find((m) => m.content.includes("Dentist"))).toMatchObject({
      category: "contact",
      pinned: false,
      sourceThreadId: null,
    });

    const duplicateImport = await fetch(
      `${harness.server.url}/api/memories/import`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ markdown }),
      },
    );
    expect(duplicateImport.status).toBe(200);
    expect(await readJson<MemoryImportResponse>(duplicateImport)).toEqual({
      imported: 0,
      skipped: 3,
      total: 3,
    });
  });

  it("hydrates optional cloud embeddings into hybrid FTS5 + vector retrieval", async () => {
    harness = await createHarness(temp);
    const key = await fetch(
      `${harness.server.url}/api/settings/models/providers/openai`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ apiKey: "sk-openai-test-key-5555" }),
      },
    );
    expect(key.status).toBe(200);
    const settingsResponse = await fetch(
      `${harness.server.url}/api/settings/memory`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          embeddingProvider: "openai",
          embeddingModel: "text-embedding-3-small",
        }),
      },
    );
    expect(settingsResponse.status).toBe(200);
    const settings = await readJson<MemorySettingsResponse>(settingsResponse);
    expect(settings.embedding).toEqual({
      provider: "openai",
      model: "text-embedding-3-small",
      configured: true,
    });

    harness.gateway.setEmbedHandler((request) => {
      const text = request.text.toLowerCase();
      if (
        text.includes("remote") ||
        text.includes("working from home") ||
        text.includes("fridays")
      ) {
        return [1, 0, 0];
      }
      if (text.includes("ramen") || text.includes("spicy")) {
        return [0, 1, 0];
      }
      if (text.includes("passport")) {
        return [0, 0, 1];
      }
      return [0.2, 0.2, 0.2];
    });

    const remote = await createMemory(harness, {
      content: "Prefers working from home on Fridays.",
      category: "preference",
    });
    const ramen = await createMemory(harness, {
      content: "Likes spicy ramen on weekends.",
      category: "preference",
    });
    const passport = await createMemory(harness, {
      content: "Passport renewal is due next year.",
      category: "fact",
    });

    await sendAndComplete(harness, "Help me plan my remote schedule");

    const system = reasoningRequest(harness, 0).messages[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain("working from home on Fridays");
    expect(system?.content).not.toContain("spicy ramen");
    expect(system?.content).not.toContain("Passport renewal");
    expect(
      harness.gateway.embedRequests.some((request) =>
        request.text.includes("remote schedule"),
      ),
    ).toBe(true);

    const embeddedRows = harness.cp.sqlite
      .prepare(
        "SELECT id, embedding IS NOT NULL AS has_embedding FROM memories ORDER BY id",
      )
      .all() as Array<{ id: number; has_embedding: number }>;
    expect(
      embeddedRows.find((row) => row.id === remote.id)?.has_embedding,
    ).toBe(1);
  });

  it("retrieves Chinese unsegmented queries without cloud embeddings and prioritizes CJK content matches over generic Latin tokens", async () => {
    harness = await createHarness(temp);
    await createMemory(harness, {
      content: "主人每天早上喝燕麦奶澳白咖啡，不加糖。",
      category: "preference",
      sourceThreadId: "side-coffee",
    });
    await createMemory(harness, {
      content: "主人的牙医是张医生，在静安寺附近。",
      category: "contact",
      sourceThreadId: "side-health",
    });
    await createMemory(harness, {
      content: "Muse 每周一早上会提醒查看日程。",
      category: "fact",
      sourceThreadId: "side-work",
    });
    await createMemory(harness, {
      content: "主人护照 2031 年到期。",
      category: "fact",
    });

    await sendAndComplete(harness, "推荐一家适合早餐的咖啡店");
    const coffeeSystem = reasoningRequest(harness, 0).messages[0]?.content ?? "";
    expect(coffeeSystem).toContain("燕麦奶澳白咖啡");
    expect(coffeeSystem).not.toContain("护照 2031");
    expect(coffeeSystem).not.toContain("张医生");

    await sendAndComplete(harness, "Muse帮我查一下牙医预约");
    const dentistSystem = reasoningRequest(harness, 1).messages[0]?.content ?? "";
    expect(dentistSystem).toContain("张医生");
    expect(dentistSystem).not.toContain("护照 2031");

    const searched = harness.cp.memory.search("帮我查一下牙医电话");
    expect(searched.some((item) => item.content.includes("张医生"))).toBe(true);

    const passportSearched = harness.cp.memory.search("我的护照什么时候到期");
    expect(passportSearched.some((item) => item.content.includes("2031"))).toBe(true);

    // Spec c3/c4/c5/c6: CJK nouns with filler chars, single-char nouns, mixed Latin+CJK, word-boundary Latin, trailing keywords
    await createMemory(harness, {
      content: "主人周末在学弹吉他。",
      category: "fact",
    });
    await createMemory(harness, {
      content: "主人最喜欢的酒吧在巨鹿路。",
      category: "preference",
    });
    await createMemory(harness, {
      content: "今年旅行目的地是京都。",
      category: "goal",
    });
    await createMemory(harness, {
      content: "主人养了一只橘猫，叫豆豆。",
      category: "fact",
    });
    await createMemory(harness, {
      content: "系统C盘快满了，记得清理缓存。",
      category: "fact",
    });
    await createMemory(harness, {
      content: "Owner is allergic to peanuts and prefers window seats on flights.",
      category: "fact",
    });

    expect(
      harness.cp.memory.search("练习吉他").some((m) => m.content.includes("弹吉他")),
    ).toBe(true);
    expect(
      harness.cp.memory.search("推荐酒吧").some((m) => m.content.includes("巨鹿路")),
    ).toBe(true);
    expect(
      harness.cp.memory.search("去目的地怎么走").some((m) => m.content.includes("京都")),
    ).toBe(true);
    expect(
      harness.cp.memory.search("我的猫呢").some((m) => m.content.includes("橘猫")),
    ).toBe(true);
    expect(
      harness.cp.memory.search("清理C盘").some((m) => m.content.includes("C盘")),
    ).toBe(true);
    const tsMatches = harness.cp.memory.search("用 ts 写脚本");
    expect(tsMatches.some((m) => m.content.includes("peanuts"))).toBe(false);
    const longTrailing = harness.cp.memory.search(
      "今天忙了一整天开完三个会又整理完文档现在准备规划一下下半年休假计划顺便看看今年旅行目的地是京都吗",
    );
    expect(longTrailing.some((m) => m.content.includes("京都"))).toBe(true);
  });

  it("shares unpinned standing rules and addressing preferences from Side Chats into Main Chat on every turn without leaking unrelated preferences or lookalikes", async () => {
    harness = await createHarness(temp);
    await createMemory(harness, {
      content: "回答代码问题一律先给结论再给细节。",
      category: "rule",
      pinned: false,
      sourceThreadId: "side-rules",
    });
    await createMemory(harness, {
      content: "主人给我起的称呼是「阿布」，应答时用这个名字自称。",
      category: "preference",
      pinned: false,
      sourceThreadId: "side-persona",
    });
    await createMemory(harness, {
      content: "Owner wants Muse to refer to itself as Jarvis.",
      category: "preference",
      pinned: false,
      sourceThreadId: "side-en",
    });
    await createMemory(harness, {
      content: "Owner prefers to be called Alex.",
      category: "preference",
      pinned: false,
      sourceThreadId: "side-en",
    });
    await createMemory(harness, {
      content: "Mom will call me on Sunday.",
      category: "fact",
      pinned: false,
    });
    await createMemory(harness, {
      content: "朋友小李自称是咖啡大师。",
      category: "contact",
      pinned: false,
    });
    await createMemory(harness, {
      content: "猫一听到开罐头就应声跑过来。",
      category: "fact",
      pinned: false,
    });
    await createMemory(harness, {
      content: "Likes spicy ramen on weekends.",
      category: "preference",
      pinned: false,
      sourceThreadId: "side-food",
    });
    await createMemory(harness, {
      content: "Owner's passport expires in 2031.",
      category: "fact",
      pinned: false,
    });

    await sendAndComplete(harness, "帮我列个明天的待办清单");
    const system = reasoningRequest(harness, 0).messages[0]?.content ?? "";
    expect(system).toContain("回答代码问题一律先给结论再给细节");
    expect(system).toContain("阿布");
    expect(system).toContain("Jarvis");
    expect(system).toContain("called Alex");
    expect(system).not.toContain("Mom will call me");
    expect(system).not.toContain("朋友小李");
    expect(system).not.toContain("开罐头");
    expect(system).not.toContain("spicy ramen");
    expect(system).not.toContain("passport expires");

    const directSearch = harness.cp.memory.search("你为什么不自称阿布");
    expect(directSearch.some((item) => item.content.includes("阿布"))).toBe(true);
  });
});
