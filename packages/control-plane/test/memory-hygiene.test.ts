import { afterEach, describe, expect, it, vi } from "vitest";
import { MAIN_THREAD_ID } from "@muse/shared";
import { exportSystemFiles } from "../src/data-controls/export-builders.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { eventHooks, messages, routines, runs, threads } from "../src/db/schema.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import {
  DISTILLATION_SYSTEM_PROMPT,
  MAX_ASSISTANT_TURN_CHARS,
  MAX_DISTILLATION_TRANSCRIPT_CHARS,
  MAX_DISTILLED_CANDIDATES_PER_RUN,
  MAX_DISTILLED_MEMORY_CHARS,
  MAX_OWNER_TURN_CHARS,
  buildBoundedDistillationTranscript,
  classifyMemoryCandidate,
  findMergeTarget,
  isNoisyDistilledCandidate,
  normalizeMemoryContent,
  parseDistilledCandidates,
} from "../src/memory/memory-distill-parser.js";
import { MemoryService } from "../src/memory/service.js";
import { createMemoryAgentTools, MEMORY_TOOL_NAMES } from "../src/memory/tools.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { SystemFilesService } from "../src/system-files/service.js";
import { Vault } from "../src/vault/vault.js";
import { TEST_MASTER_KEY } from "./helpers.js";
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";

describe("Slice 1: strict auto-distillation rubric, caps, and noise filter", () => {
  it("encodes Owner-centric rubric, forbid list, and conciseness limits in DISTILLATION_SYSTEM_PROMPT", () => {
    expect(DISTILLATION_SYSTEM_PROMPT).toContain("[]");
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/about the Owner/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/Artifact/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/Space/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/localStorage/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/Routine/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/Event Hook/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/GitHub stars|prices|snapshots/i);
    expect(DISTILLATION_SYSTEM_PROMPT).toContain("INTERNAL_ERROR");
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/120/);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/240/);
    expect(DISTILLATION_SYSTEM_PROMPT).toMatch(/\b3\b/);
  });

  it("caps distilled candidates to 3 items and <= 280 chars cleanly at sentence/word boundaries", () => {
    expect(MAX_DISTILLED_CANDIDATES_PER_RUN).toBe(3);
    expect(MAX_DISTILLED_MEMORY_CHARS).toBe(280);

    const many = parseDistilledCandidates(
      JSON.stringify([
        { content: "Owner lives in Tokyo.", category: "fact" },
        { content: "Owner prefers concise replies.", category: "preference" },
        { content: "Owner's partner is named Ken.", category: "contact" },
        { content: "Owner wants to run a marathon in 2027.", category: "goal" },
        { content: "Always verify dates in JST.", category: "rule" },
      ]),
    );
    expect(many).toHaveLength(3);
    expect(many.map((item) => item.content)).toEqual([
      "Owner lives in Tokyo.",
      "Owner prefers concise replies.",
      "Owner's partner is named Ken.",
    ]);

    // Multi-sentence essay truncates cleanly at a sentence boundary <= 280 chars
    const sentence1 =
      "Owner prefers terse TypeScript code reviews focused on correctness and edge cases without verbose style commentary or redundant praise.";
    const sentence2 =
      "Owner also likes receiving concrete code diffs whenever a bug is identified in production services.";
    const sentence3 =
      "Additionally, here is a huge sprawling trailing explanation about formatting rules, tabs versus spaces, lint rules, and unrelated workspace details that pushes this past the 280 character cap.";
    const essay = `${sentence1} ${sentence2} ${sentence3}`;
    expect(essay.length).toBeGreaterThan(350);

    const truncatedSentence = parseDistilledCandidates(
      JSON.stringify([{ content: essay, category: "preference" }]),
    );
    expect(truncatedSentence).toHaveLength(1);
    expect(truncatedSentence[0]!.content).toBe(`${sentence1} ${sentence2}`);
    expect(truncatedSentence[0]!.content.length).toBeLessThanOrEqual(280);

    // Single long sentence without punctuation truncates cleanly at a word boundary
    const longSingleSentence = Array.from(
      { length: 45 },
      (_, i) => `word${String(i).padStart(2, "0")}`,
    ).join(" ");
    expect(longSingleSentence.length).toBeGreaterThan(300);
    const truncatedWord = parseDistilledCandidates(
      JSON.stringify([{ content: longSingleSentence, category: "fact" }]),
    );
    expect(truncatedWord).toHaveLength(1);
    expect(truncatedWord[0]!.content.length).toBeLessThanOrEqual(280);
    expect(truncatedWord[0]!.content.endsWith("word4")).toBe(false);
    expect(
      longSingleSentence.startsWith(`${truncatedWord[0]!.content} `),
    ).toBe(true);

    // Unbroken 5,000-char string truncates cleanly to exact 280 chars
    const unbroken = parseDistilledCandidates(
      JSON.stringify([{ content: "x".repeat(5_000), category: "fact" }]),
    );
    expect(unbroken).toHaveLength(1);
    expect(unbroken[0]!.content).toHaveLength(280);
  });

  it("filters obvious runtime noise, stack traces, and Artifact/Space UUID specs while keeping clean Owner memories", () => {
    const noisySamples = [
      "INTERNAL_ERROR: Sandbox RPC failed after 30000ms timeout while fetching page",
      "Sandbox RPC failed: browser_navigate timed out on upstream proxy",
      "TypeError: Cannot read properties of undefined\n    at runTool (/app/src/tools.ts:42:11)",
      "Traceback (most recent call last):\n  File \"main.py\", line 14, in <module>",
      "Created Todo Space (Artifact ID: 550e8400-e29b-41d4-a716-446655440000) with 42KB single-file HTML and localStorage persistence.",
      "Artifact 123e4567-e89b-12d3-a456-426614174000 stores the 18KB dashboard HTML spec.",
      "<!DOCTYPE html><html><body><script>localStorage.setItem('state', '{}')</script></body></html>",
    ];
    for (const sample of noisySamples) {
      expect(isNoisyDistilledCandidate(sample), sample).toBe(true);
    }

    const cleanSamples = [
      "Owner prefers concise Chinese replies.",
      "Owner's dentist is Dr. Silva.",
      "Owner builds HTML dashboards for work and likes minimalist dark UI.",
      "Always ask before sending external emails.",
      "Owner wants to launch Muse Local by Q3.",
    ];
    for (const sample of cleanSamples) {
      expect(isNoisyDistilledCandidate(sample), sample).toBe(false);
    }

    // parseDistilledCandidates skips noisy items before filling the 3-item cap
    const mixed = parseDistilledCandidates(
      JSON.stringify([
        {
          content: "INTERNAL_ERROR: Sandbox RPC failed on browser_read",
          category: "fact",
        },
        {
          content:
            "Space Artifact ID 550e8400-e29b-41d4-a716-446655440000 uses 30KB HTML and localStorage.",
          category: "fact",
        },
        { content: "Owner lives in Shanghai.", category: "fact" },
        { content: "Owner prefers oat milk lattes.", category: "preference" },
        { content: "Owner's dog is named Mochi.", category: "fact" },
        { content: "Owner runs on Sunday mornings.", category: "goal" },
      ]),
    );
    expect(mixed).toEqual([
      { content: "Owner lives in Shanghai.", category: "fact" },
      { content: "Owner prefers oat milk lattes.", category: "preference" },
      { content: "Owner's dog is named Mochi.", category: "fact" },
    ]);
  });
});

describe("Slice 2: prevent merge-to-longer memory bloat", () => {
  it("allows moderate refinements while skipping bloated expansions (> 2.5x or > 280 chars)", () => {
    const existing = [
      { id: 1, content: "Owner prefers window seats.", category: "preference" as const },
      {
        id: 2,
        content:
          "Owner prefers concise engineering status updates with explicit owners, milestone dates, and unresolved blockers listed clearly at the top of each message.",
        category: "preference" as const,
      },
    ];

    // Moderate refinement (48 chars vs 27 chars -> 1.78x <= 2.5x, <= 280 chars) still merges
    const moderate = {
      content: "Owner prefers window seats on long-haul flights.",
      category: "preference" as const,
    };
    expect(classifyMemoryCandidate(existing, moderate)).toEqual({
      kind: "merge",
      content: moderate.content,
      category: "preference",
    });
    expect(findMergeTarget(existing, moderate)?.id).toBe(1);

    // Bloated substring expansion (> 2.5x existing length: 180 chars vs 27 chars -> 6.6x) is skipped
    const bloatedSubstring = {
      content:
        "Owner prefers window seats. When booking flights for upcoming work trips, also compare airlines, fare classes, lounge access, baggage allowances, seat pitch, and cancellation rules in detail.",
      category: "preference" as const,
    };
    expect(classifyMemoryCandidate(existing, bloatedSubstring)).toEqual({
      kind: "skip",
    });
    expect(findMergeTarget(existing, bloatedSubstring)).toBeUndefined();

    // High-similarity expansion exceeding MAX_DISTILLED_MEMORY_CHARS (280) is skipped even when ratio < 2.5x
    const overCapExpansion = {
      content: `${existing[1]!.content} Furthermore, avoid unnecessary background preamble, summarize test verification commands, highlight risk mitigations, call out schema changes, and keep every bullet tightly scoped for weekly stakeholder check-ins.`,
      category: "preference" as const,
    };
    expect(overCapExpansion.content.length).toBeGreaterThan(280);
    expect(
      overCapExpansion.content.length / existing[1]!.content.length,
    ).toBeLessThan(2.5);
    expect(classifyMemoryCandidate(existing, overCapExpansion)).toEqual({
      kind: "skip",
    });
    expect(findMergeTarget(existing, overCapExpansion)).toBeUndefined();

    // Multi-paragraph wall of text containing existing memory is skipped even under 280 chars
    const multiParagraph = {
      content:
        "Owner prefers window seats.\n\nSecond paragraph adding unrelated trip notes.",
      category: "preference" as const,
    };
    expect(classifyMemoryCandidate(existing, multiParagraph)).toEqual({
      kind: "skip",
    });
    expect(findMergeTarget(existing, multiParagraph)).toBeUndefined();
  });

  it("strips CJK trailing punctuation and evaluates exact/subsumed skip across ALL entries before merge", () => {
    expect(normalizeMemoryContent("主人喜欢中文回复。")).toBe("主人喜欢中文回复");
    expect(normalizeMemoryContent("主人喜欢中文回复！？；：、…~ ")).toBe(
      "主人喜欢中文回复",
    );

    expect(
      classifyMemoryCandidate(
        [{ content: "主人喜欢中文回复。", category: "preference" }],
        { content: "主人喜欢中文回复", category: "preference" },
      ),
    ).toEqual({ kind: "skip" });

    expect(
      classifyMemoryCandidate(
        [{ content: "主人喜欢中文回复。", category: "preference" }],
        { content: "主人喜欢中文回复，优先给代码示例。", category: "preference" },
      ),
    ).toEqual({
      kind: "merge",
      content: "主人喜欢中文回复，优先给代码示例。",
      category: "preference",
    });

    // Entry 0 is shorter (mergeable), entry 1 already matches the candidate -> must SKIP, not merge entry 0 into a duplicate!
    expect(
      classifyMemoryCandidate(
        [
          { content: "Owner prefers window seats.", category: "preference" },
          {
            content: "Owner prefers window seats on long-haul flights.",
            category: "preference",
          },
        ],
        {
          content: "Owner prefers window seats on long-haul flights.",
          category: "preference",
        },
      ),
    ).toEqual({ kind: "skip" });
  });
});

function createDistillerFixture() {
  let nowMs = Date.parse("2026-07-01T10:00:00.000Z");
  const clock = () => new Date(nowMs);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
  const models = new ModelSettingsService(handle.db, vault, { clock });
  models.setProviderKey("anthropic", "sk-ant-hygiene-test-1234");
  models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
  const gateway = new ScriptedLlmGateway();
  const memory = new MemoryService({
    db: handle.db,
    sqlite: handle.sqlite,
    models,
    gateway,
    clock,
  });
  handle.db
    .insert(threads)
    .values({
      id: MAIN_THREAD_ID,
      kind: "main",
      title: "Main Chat",
      createdAt: nowMs,
      updatedAt: nowMs,
    })
    .run();
  return {
    handle,
    models,
    gateway,
    memory,
    clock,
    nowMs: () => nowMs,
    advanceMs: (deltaMs: number) => {
      nowMs += deltaMs;
    },
  };
}

describe("Slice 3: Owner-focused bounded transcript and routine auto-distillation skip", () => {
  let handle: DatabaseHandle | null = null;
  let memory: MemoryService | null = null;

  afterEach(() => {
    memory?.close();
    handle?.close();
    memory = null;
    handle = null;
  });

  it("caps Assistant turns to 600 chars, preserves Owner turns up to 1,500 chars, and bounds total transcript to 4,000 chars while prioritizing Owner turns", () => {
    expect(MAX_OWNER_TURN_CHARS).toBe(1_500);
    expect(MAX_ASSISTANT_TURN_CHARS).toBe(600);
    expect(MAX_DISTILLATION_TRANSCRIPT_CHARS).toBe(4_000);

    const ownerMessage = `Owner detail: ${"A".repeat(1_200)} end-marker`;
    const verboseAssistant = `<html>${"B".repeat(2_000)}</html>`;
    const lateOwnerSteering = "Please call me Alex and reply in Chinese.";

    const rows = [
      { role: "owner", content: ownerMessage },
      { role: "tool", content: "raw tool output should be ignored" },
      ...Array.from({ length: 8 }, (_, idx) => ({
        role: "assistant",
        content: `Turn ${idx}: ${verboseAssistant}`,
      })),
      { role: "owner", content: lateOwnerSteering },
    ];

    const transcript = buildBoundedDistillationTranscript(rows);
    expect(transcript.length).toBeLessThanOrEqual(4_000);
    expect(transcript).toContain("end-marker");
    expect(transcript).toContain(lateOwnerSteering);
    expect(transcript).not.toContain("raw tool output should be ignored");

    for (const line of transcript.split("\n")) {
      if (line.startsWith("Assistant: ")) {
        expect(line.slice("Assistant: ".length).length).toBeLessThanOrEqual(600);
      }
      if (line.startsWith("Owner: ")) {
        expect(line.slice("Owner: ".length).length).toBeLessThanOrEqual(1_500);
      }
    }
  });

  it("skips auto-distillation on routine Runs and sends bounded transcripts on normal Runs", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    memory = fixture.memory;

    // 1. Automated Routine run -> skipped completely without calling gateway
    const routineId = "routine-morning-brief";
    handle.db
      .insert(routines)
      .values({
        id: routineId,
        name: "Morning Brief",
        instruction: "Run daily tech digest",
        threadId: MAIN_THREAD_ID,
        createdAt: fixture.nowMs(),
        updatedAt: fixture.nowMs(),
      })
      .run();
    const routineRunId = "run-routine-1";
    handle.db
      .insert(runs)
      .values({
        id: routineRunId,
        threadId: MAIN_THREAD_ID,
        routineId,
        status: "completed",
        createdAt: fixture.nowMs(),
      })
      .run();
    handle.db
      .insert(messages)
      .values([
        {
          threadId: MAIN_THREAD_ID,
          runId: routineRunId,
          role: "owner",
          content: "Run daily tech digest",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
        {
          threadId: MAIN_THREAD_ID,
          runId: routineRunId,
          role: "assistant",
          content: "Repo X reached 12,450 GitHub stars today.",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
      ])
      .run();

    fixture.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          { content: "Repo X reached 12,450 GitHub stars.", category: "fact" },
        ]),
      ]),
    );
    memory.triggerExtraction({
      threadId: MAIN_THREAD_ID,
      runId: routineRunId,
      routineId: "routine-morning-brief",
    });
    await memory.waitForIdle();
    expect(fixture.gateway.memoryRequests).toHaveLength(0);
    expect(memory.list()).toHaveLength(0);

    // 2. Normal Owner chat run -> distills with bounded transcript
    const normalRunId = "run-owner-1";
    handle.db
      .insert(runs)
      .values({
        id: normalRunId,
        threadId: MAIN_THREAD_ID,
        routineId: null,
        status: "completed",
        createdAt: fixture.nowMs(),
      })
      .run();
    handle.db
      .insert(messages)
      .values([
        {
          threadId: MAIN_THREAD_ID,
          runId: normalRunId,
          role: "owner",
          content: "Remember I prefer concise bullet points.",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
        {
          threadId: MAIN_THREAD_ID,
          runId: normalRunId,
          role: "assistant",
          content: `Here is a long Space summary: ${"Z".repeat(3_000)}`,
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
      ])
      .run();

    // Re-queue cleanly for the normal run (replace unused queued response from skipped routine run)
    const freshGateway = new ScriptedLlmGateway();
    freshGateway.enqueueMemory(
      streamText([
        JSON.stringify([
          { content: "Owner prefers concise bullet points.", category: "preference" },
        ]),
      ]),
    );
    const boundedMemory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: freshGateway,
      clock: fixture.clock,
    });
    try {
      boundedMemory.triggerExtraction({
        threadId: MAIN_THREAD_ID,
        runId: normalRunId,
        routineId: null,
      });
      await boundedMemory.waitForIdle();
      expect(freshGateway.memoryRequests).toHaveLength(1);
      const userPayload = JSON.parse(
        freshGateway.memoryRequests[0]!.messages[1]!.content,
      ) as { transcript: string };
      expect(userPayload.transcript).toContain(
        "Owner: Remember I prefer concise bullet points.",
      );
      const assistantLine = userPayload.transcript
        .split("\n")
        .find((line) => line.startsWith("Assistant: "));
      expect(assistantLine).toBeDefined();
      expect(assistantLine!.slice("Assistant: ".length).length).toBeLessThanOrEqual(600);
      expect(userPayload.transcript.length).toBeLessThanOrEqual(4_000);
      expect(boundedMemory.list().map((item) => item.content)).toEqual([
        "Owner prefers concise bullet points.",
      ]);
    } finally {
      boundedMemory.close();
    }
  });

  it("skips auto-distillation on Event Hook and Heartbeat runs and supports abortPendingExtractions without closing", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    memory = fixture.memory;

    // Event Hook run with routineId: null must be skipped
    const hookId = "hook-rss-1";
    handle.db
      .insert(eventHooks)
      .values({
        id: hookId,
        name: "Release Watch",
        url: "https://example.com/feed.json",
        cronExpression: "*/15 * * * *",
        threadId: MAIN_THREAD_ID,
        createdAt: fixture.nowMs(),
        updatedAt: fixture.nowMs(),
      })
      .run();
    handle.db
      .insert(runs)
      .values([
        {
          id: "run-event-hook-1",
          threadId: MAIN_THREAD_ID,
          runKind: "event_hook",
          eventHookId: hookId,
          routineId: null,
          status: "completed",
          createdAt: fixture.nowMs(),
        },
        {
          id: "run-heartbeat-1",
          threadId: MAIN_THREAD_ID,
          runKind: "heartbeat",
          eventHookId: null,
          routineId: null,
          status: "completed",
          createdAt: fixture.nowMs(),
        },
      ])
      .run();
    handle.db
      .insert(messages)
      .values([
        {
          threadId: MAIN_THREAD_ID,
          runId: "run-event-hook-1",
          role: "owner",
          content: "Check release feed updates",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
        {
          threadId: MAIN_THREAD_ID,
          runId: "run-heartbeat-1",
          role: "owner",
          content: "Run heartbeat checklist",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
      ])
      .run();

    memory.triggerExtraction({ threadId: MAIN_THREAD_ID, runId: "run-event-hook-1" });
    memory.triggerExtraction({ threadId: MAIN_THREAD_ID, runId: "run-heartbeat-1" });
    await memory.waitForIdle();
    expect(fixture.gateway.memoryRequests).toHaveLength(0);
    expect(memory.list()).toHaveLength(0);

    // abortPendingExtractions aborts in-flight extraction without resurrecting data AND keeps service usable after reset
    handle.db
      .insert(runs)
      .values([
        {
          id: "run-abort-1",
          threadId: MAIN_THREAD_ID,
          runKind: "chat",
          status: "completed",
          createdAt: fixture.nowMs(),
        },
        {
          id: "run-after-abort",
          threadId: MAIN_THREAD_ID,
          runKind: "chat",
          status: "completed",
          createdAt: fixture.nowMs(),
        },
      ])
      .run();
    handle.db
      .insert(messages)
      .values([
        {
          threadId: MAIN_THREAD_ID,
          runId: "run-abort-1",
          role: "owner",
          content: "Pre-reset memory that must not resurrect.",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
        {
          threadId: MAIN_THREAD_ID,
          runId: "run-after-abort",
          role: "owner",
          content: "Post-reset memory: I drink espresso.",
          createdAt: fixture.nowMs(),
          updatedAt: fixture.nowMs(),
        },
      ])
      .run();

    let streamStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      streamStarted = resolve;
    });
    const abortAwareGateway = new ScriptedLlmGateway();
    abortAwareGateway.enqueueMemory(async function* (request) {
      streamStarted();
      await new Promise<void>((resolve) => {
        if (request.signal?.aborted) {
          resolve();
          return;
        }
        request.signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      yield {
        type: "text-delta",
        text: JSON.stringify([{ content: "Should not resurrect", category: "fact" }]),
      };
      yield { type: "done", usage: { inputTokens: 10, outputTokens: 10 } };
    });
    abortAwareGateway.enqueueMemory(
      streamText([
        JSON.stringify([{ content: "Owner drinks espresso.", category: "preference" }]),
      ]),
    );

    const abortableMemory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: abortAwareGateway,
      clock: fixture.clock,
    });
    try {
      abortableMemory.triggerExtraction({ threadId: MAIN_THREAD_ID, runId: "run-abort-1" });
      await startedPromise;
      await abortableMemory.abortPendingExtractions();
      expect(abortableMemory.list()).toHaveLength(0);

      // Must still accept new extractions after abortPendingExtractions (not closed!)
      abortableMemory.triggerExtraction({ threadId: MAIN_THREAD_ID, runId: "run-after-abort" });
      await abortableMemory.waitForIdle();
      expect(abortableMemory.list().map((item) => item.content)).toEqual([
        "Owner drinks espresso.",
      ]);
    } finally {
      abortableMemory.close();
    }
  });
});

describe("Slice 4: concise memory_save guidance and normalized deduplication", () => {
  let handle: DatabaseHandle | null = null;
  let memory: MemoryService | null = null;

  afterEach(() => {
    memory?.close();
    handle?.close();
    memory = null;
    handle = null;
  });

  it("guides the agent to store only concise Owner memories and forbids Artifact/Routine/transient noise", () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    memory = fixture.memory;

    const saveTool = createMemoryAgentTools(memory).find(
      (tool) => tool.name === MEMORY_TOOL_NAMES.save,
    );
    expect(saveTool).toBeDefined();
    expect(saveTool!.description).toMatch(/about the Owner/i);
    expect(saveTool!.description).toMatch(/160/);
    expect(saveTool!.description).toContain("list_artifacts");
    expect(saveTool!.description).toContain("routine_list");
    expect(saveTool!.description).toMatch(/Artifact|Space/i);
    expect(saveTool!.description).toMatch(/Routine/i);
    expect(saveTool!.description).toMatch(/web stats|snapshots/i);
    expect(saveTool!.description).toMatch(/tool errors|temporary/i);
  });

  it("deduplicates exact normalized matches in memory_save by updating timestamp and pin in-place", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    memory = fixture.memory;

    const saveTool = createMemoryAgentTools(memory).find(
      (tool) => tool.name === MEMORY_TOOL_NAMES.save,
    )!;
    const context = {
      runId: "run-save-1",
      threadId: MAIN_THREAD_ID,
      toolCallId: "tc-1",
      signal: new AbortController().signal,
    };

    const first = (await saveTool.execute(
      {
        content: "Owner prefers dark mode.",
        category: "preference",
        pinned: false,
      },
      context,
    )) as { memory: { id: number; updatedAt: string; pinned: boolean; category: string } };
    expect(memory.list()).toHaveLength(1);
    expect(first.memory.pinned).toBe(false);
    expect(first.memory.category).toBe("preference");

    fixture.advanceMs(5_000);
    const second = (await saveTool.execute(
      {
        content: "  owner   prefers dark mode!!! ",
        category: "fact",
        pinned: true,
      },
      context,
    )) as {
      memory: { id: number; updatedAt: string; pinned: boolean; category: string };
      deduplicated?: boolean;
    };
    expect(memory.list()).toHaveLength(1);
    expect(second.deduplicated).toBe(true);
    expect(second.memory.id).toBe(first.memory.id);
    expect(second.memory.pinned).toBe(true);
    expect(second.memory.category).toBe("preference");
    expect(second.memory.updatedAt).not.toBe(first.memory.updatedAt);

    // Calling again without pinned keeps pinned=true and refreshes updatedAt
    fixture.advanceMs(5_000);
    const third = (await saveTool.execute(
      { content: "Owner prefers dark mode" },
      context,
    )) as {
      memory: { id: number; updatedAt: string; pinned: boolean };
      deduplicated?: boolean;
    };
    expect(memory.list()).toHaveLength(1);
    expect(third.deduplicated).toBe(true);
    expect(third.memory.id).toBe(first.memory.id);
    expect(third.memory.pinned).toBe(true);
    expect(third.memory.updatedAt).not.toBe(second.memory.updatedAt);

    // Upgrading an existing generic "fact" to a more specific category ("rule") deduplicates cleanly
    const ruleBase = (await saveTool.execute(
      { content: "Always confirm before sending external emails", category: "fact" },
      context,
    )) as { memory: { id: number; category: string } };
    fixture.advanceMs(5_000);
    const ruleUpgraded = (await saveTool.execute(
      { content: "always confirm before sending external emails.", category: "rule" },
      context,
    )) as { memory: { id: number; category: string }; deduplicated?: boolean };
    expect(memory.list()).toHaveLength(2);
    expect(ruleUpgraded.deduplicated).toBe(true);
    expect(ruleUpgraded.memory.id).toBe(ruleBase.memory.id);
    expect(ruleUpgraded.memory.category).toBe("rule");

    // CJK trailing punctuation deduplicates cleanly
    const cjkBase = (await saveTool.execute(
      { content: "主人喜欢中文回复。", category: "preference" },
      context,
    )) as { memory: { id: number } };
    fixture.advanceMs(5_000);
    const cjkDup = (await saveTool.execute(
      { content: "主人喜欢中文回复", category: "preference" },
      context,
    )) as { memory: { id: number }; deduplicated?: boolean };
    expect(memory.list()).toHaveLength(3);
    expect(cjkDup.deduplicated).toBe(true);
    expect(cjkDup.memory.id).toBe(cjkBase.memory.id);
  });
});

describe("Slice 5: MemoryService onChanged sync hook for MEMORY.md", () => {
  let handle: DatabaseHandle | null = null;
  let memory: MemoryService | null = null;

  afterEach(() => {
    memory?.close();
    handle?.close();
    memory = null;
    handle = null;
  });

  it("invokes onChanged across create, update, delete, importMarkdown, and distiller create/merge while swallowing callback errors", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    fixture.memory.close();

    const onChanged = vi.fn();
    memory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: fixture.gateway,
      clock: fixture.clock,
      onChanged,
    });

    // create
    const created = memory.create({
      content: "Owner prefers window seats.",
      category: "preference",
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    // update
    memory.update(created.id, { pinned: true });
    expect(onChanged).toHaveBeenCalledTimes(2);

    // export + delete + importMarkdown
    const exported = memory.exportMarkdown();
    memory.delete(created.id);
    expect(onChanged).toHaveBeenCalledTimes(3);

    memory.importMarkdown(exported, { replace: true });
    expect(onChanged).toHaveBeenCalledTimes(4);

    // distiller create + distiller merge
    const runId = "run-sync-distill";
    handle.db
      .insert(runs)
      .values({
        id: runId,
        threadId: MAIN_THREAD_ID,
        routineId: null,
        status: "completed",
        createdAt: fixture.nowMs(),
      })
      .run();
    handle.db
      .insert(messages)
      .values({
        threadId: MAIN_THREAD_ID,
        runId,
        role: "owner",
        content: "Book window seats on long-haul flights and remember my cat Miso.",
        createdAt: fixture.nowMs(),
        updatedAt: fixture.nowMs(),
      })
      .run();
    fixture.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          {
            content: "Owner prefers window seats on long-haul flights.",
            category: "preference",
          },
          { content: "Owner has a cat named Miso.", category: "fact" },
        ]),
      ]),
    );
    memory.triggerExtraction({ threadId: MAIN_THREAD_ID, runId, routineId: null });
    await memory.waitForIdle();
    expect(onChanged).toHaveBeenCalledTimes(6);

    // Throwing callback must never break memory CRUD
    memory.setOnChanged(() => {
      throw new Error("MEMORY.md sync failed");
    });
    const resilient = memory.create({
      content: "Owner works in UTC+8.",
      category: "fact",
    });
    expect(() => memory!.update(resilient.id, { pinned: true })).not.toThrow();
    expect(() => memory!.importMarkdown(exported)).not.toThrow();
    expect(() => memory!.delete(resilient.id)).not.toThrow();
  });

  it("syncs SystemFilesService MEMORY.md automatically via setOnChanged", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    fixture.memory.close();

    const viaOption = vi.fn();
    memory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: fixture.gateway,
      clock: fixture.clock,
      onChanged: viaOption,
    });
    memory.create({ content: "Owner drinks matcha.", category: "preference" });
    expect(viaOption).toHaveBeenCalledTimes(1);

    const sandboxFiles = new Map<string, string>();
    const sandboxClient = {
      isConfigured: () => true,
      writeFile: vi.fn(async (filePath: string, content: string) => {
        sandboxFiles.set(filePath, content);
        return { path: filePath, bytes: Buffer.byteLength(content, "utf8") };
      }),
    } as unknown as SandboxClientLike;

    const systemFiles = new SystemFilesService({
      db: handle.db,
      clock: fixture.clock,
      memory,
      sandboxClient,
    });
    memory.setOnChanged(() => systemFiles.syncMemoryMarkdown());

    const created = memory.create({
      content: "Owner prefers TypeScript strict mode.",
      category: "preference",
    });
    await systemFiles.flushMemorySync();
    const afterCreate = exportSystemFiles(handle.db).find(
      (file) => file.path === "MEMORY.md",
    );
    expect(afterCreate?.content).toContain("Owner prefers TypeScript strict mode.");
    expect(sandboxFiles.get("MEMORY.md")).toContain(
      "Owner prefers TypeScript strict mode.",
    );

    memory.delete(created.id);
    await systemFiles.flushMemorySync();
    const afterDelete = exportSystemFiles(handle.db).find(
      (file) => file.path === "MEMORY.md",
    );
    expect(afterDelete?.content).not.toContain(
      "Owner prefers TypeScript strict mode.",
    );
    expect(sandboxFiles.get("MEMORY.md")).not.toContain(
      "Owner prefers TypeScript strict mode.",
    );
  });

  it("saveContent('MEMORY.md', raw) avoids re-entrant double-broadcast and writes canonical markdown to SQLite and Sandbox", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    fixture.memory.close();

    memory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: fixture.gateway,
      clock: fixture.clock,
    });
    const sandboxFiles = new Map<string, string>();
    const sandboxClient = {
      isConfigured: () => true,
      writeFile: vi.fn(async (filePath: string, content: string) => {
        sandboxFiles.set(filePath, content);
        return { path: filePath, bytes: Buffer.byteLength(content, "utf8") };
      }),
    } as unknown as SandboxClientLike;
    const events: Array<{ type: string; path?: string }> = [];
    const systemFiles = new SystemFilesService({
      db: handle.db,
      clock: fixture.clock,
      memory,
      sandboxClient,
      realtime: { broadcast: (event) => events.push(event as { type: string; path?: string }) },
    });
    memory.setOnChanged(() => systemFiles.syncMemoryMarkdown());

    const rawInput = [
      "# Muse Memory",
      "",
      "Hand-edited header note",
      "<!-- muse-memory:start -->",
      "category: preference",
      "",
      "Owner loves oolong tea.",
      "<!-- muse-memory:end -->",
      "",
      "",
    ].join("\n");
    const saved = await systemFiles.saveContent("MEMORY.md", rawInput);
    const canonical = memory.exportMarkdown();

    expect(canonical).not.toBe(rawInput);
    expect(canonical).toContain("Owner loves oolong tea.");
    expect(saved.content).toBe(canonical);
    const dbRow = exportSystemFiles(handle.db).find((file) => file.path === "MEMORY.md");
    expect(dbRow?.content).toBe(canonical);
    expect(sandboxFiles.get("MEMORY.md")).toBe(canonical);

    const memoryFileEvents = events.filter(
      (event) => event.type === "system_file.updated" && event.path === "MEMORY.md",
    );
    expect(memoryFileEvents).toHaveLength(1);
    expect(sandboxClient.writeFile).toHaveBeenCalledTimes(1);
  });

  it("serializes and coalesces rapid Sandbox MEMORY.md writes so latest content always wins without overlap", async () => {
    const fixture = createDistillerFixture();
    handle = fixture.handle;
    fixture.memory.close();

    memory = new MemoryService({
      db: handle.db,
      sqlite: handle.sqlite,
      models: fixture.models,
      gateway: fixture.gateway,
      clock: fixture.clock,
    });

    let inFlight = 0;
    let maxInFlight = 0;
    const writes: string[] = [];
    const resolvers: Array<() => void> = [];
    const sandboxFiles = new Map<string, string>();
    const sandboxClient = {
      isConfigured: () => true,
      writeFile: vi.fn((filePath: string, content: string) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        writes.push(content);
        return new Promise<{ path: string; bytes: number }>((resolve) => {
          resolvers.push(() => {
            sandboxFiles.set(filePath, content);
            inFlight -= 1;
            resolve({ path: filePath, bytes: Buffer.byteLength(content, "utf8") });
          });
        });
      }),
    } as unknown as SandboxClientLike;

    const systemFiles = new SystemFilesService({
      db: handle.db,
      clock: fixture.clock,
      memory,
      sandboxClient,
    });
    memory.setOnChanged(() => systemFiles.syncMemoryMarkdown());

    memory.create({ content: "Mutation 1", category: "fact" });
    memory.create({ content: "Mutation 2", category: "fact" });
    memory.create({ content: "Mutation 3", category: "fact" });
    memory.create({ content: "Mutation 4", category: "fact" });

    // Only write #1 is in flight while #2, #3, #4 coalesce into latest pending snapshot
    expect(maxInFlight).toBe(1);
    expect(writes).toHaveLength(1);
    expect(resolvers).toHaveLength(1);

    // Finish write #1 -> should launch exactly one coalesced write with all 4 mutations
    resolvers.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(maxInFlight).toBe(1);
    expect(writes).toHaveLength(2);
    expect(resolvers).toHaveLength(1);

    // Finish write #2 -> drain complete
    resolvers.shift()!();
    await systemFiles.flushMemorySync();

    const canonical = memory.exportMarkdown();
    expect(canonical).toContain("Mutation 1");
    expect(canonical).toContain("Mutation 4");
    expect(sandboxFiles.get("MEMORY.md")).toBe(canonical);
    expect(writes[1]).toBe(canonical);
  });
});
