import { and, asc, desc, eq } from "drizzle-orm";
import {
  DEFAULT_SIDE_THREAD_TITLE,
  isConciseActivityTitle,
  normalizeActivitySummaryText,
  normalizeActivityTitleText,
  type ActivityDto,
  type RunStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages, runSteps, runs, threads } from "../db/schema.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import {
  deriveActivitySummary,
  deriveRunTitle,
  parseGeneratedActivitySummary,
  summarizeRunText,
} from "./presentation.js";
import { resolveRunKind, type RunRow } from "./run-model.js";

const ACTIVITY_SUMMARY_TIMEOUT_MS = 8_000;
const ACTIVITY_SUMMARY_CONTEXT_CHARS = 1_200;
const DEFAULT_LOCALIZED_SIDE_TITLES = new Set([
  DEFAULT_SIDE_THREAD_TITLE,
  "新侧边对话",
]);

export function isDefaultSideTitle(title: string | null): boolean {
  if (title === null || title.trim().length === 0) return true;
  return DEFAULT_LOCALIZED_SIDE_TITLES.has(title.trim());
}

export function cleanProvisionalSideTitle(input: string): string {
  const stripped = input
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const source = stripped || input.replace(/\s+/g, " ").trim();
  return Array.from(source).slice(0, 16).join("");
}

export function sanitizeGeneratedSideTitle(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  const fenced = text.match(/```(?:\w+)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) text = fenced[1].trim();
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  text = firstLine.replace(/^[-*#>\d.\s]+/, "").trim();
  text = text.replace(/^["'“”‘’`《》]+|["'“”‘’`《》]+$/g, "").trim();
  text = text.replace(/[。.!！?？,，;；:：]+$/g, "").trim();
  text = text.replace(/\s+/g, "");
  if (!text) return null;
  const chars = Array.from(text);
  if (chars.length < 4 || chars.length > 12) return null;
  if (!/[\u4e00-\u9fff]/.test(text)) return null;
  return chars.join("");
}

export interface RunActivitySummaryInput {
  runId: string;
  threadId: string;
  routineId: string | null;
  ownerContent: string;
  assistantContent: string;
  fallbackTitle: string;
  heuristicSummary: string;
}

export interface SideTitleRefinementInput {
  threadId: string;
  content: string;
  provisionalTitle: string;
  runId: string;
}

export interface ActivitySummarizerOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  isClosed: () => boolean;
  onRunUpdated: (runId: string) => void;
  onActivityUpdated: (runId: string) => void;
  onThreadUpdated: (threadId: string) => void;
}

export class ActivitySummarizer {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage: UsageService;
  private readonly isClosed: () => boolean;
  private readonly onRunUpdated: (runId: string) => void;
  private readonly onActivityUpdated: (runId: string) => void;
  private readonly onThreadUpdated: (threadId: string) => void;
  private readonly pendingTitleRefinements = new Set<Promise<void>>();
  private readonly pendingRunSummaries = new Set<Promise<void>>();

  constructor(options: ActivitySummarizerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.isClosed = options.isClosed;
    this.onRunUpdated = options.onRunUpdated;
    this.onActivityUpdated = options.onActivityUpdated;
    this.onThreadUpdated = options.onThreadUpdated;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getRunRow(runId: string): RunRow | undefined {
    return this.db.select().from(runs).where(eq(runs.id, runId)).get();
  }

  private triggerContentForRow(row: RunRow): string {
    if (row.triggerMessageId === null) return "";
    return (
      this.db
        .select({ content: messages.content })
        .from(messages)
        .where(eq(messages.id, row.triggerMessageId))
        .get()?.content ?? ""
    );
  }

  private isLegacyRawActivitySummary(
    summary: string,
    ownerContent: string,
  ): boolean {
    if (!ownerContent) return false;
    const owner = ownerContent
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleLowerCase();
    const candidate = summary
      .replace(/\s+/g, " ")
      .trim()
      .replace(/(?:…|\.\.\.)$/u, "")
      .toLocaleLowerCase();
    if (candidate.length < 20) return false;
    return owner.startsWith(candidate) || candidate.startsWith(owner);
  }

  titleForRun(row: RunRow): string {
    const stored = row.title?.trim() ?? "";
    if (isConciseActivityTitle(stored)) return stored;
    const triggerContent = this.triggerContentForRow(row);
    if (triggerContent) return deriveRunTitle(triggerContent);
    if (stored) return normalizeActivityTitleText(stored);
    return "New activity";
  }

  activitySummaryForRun(row: RunRow, title: string): string | null {
    const stored = normalizeActivitySummaryText(row.activitySummary);
    let ownerContent: string | null = null;
    if (stored) {
      if (Array.from(stored).length < 20) return stored;
      ownerContent = this.triggerContentForRow(row);
      if (!this.isLegacyRawActivitySummary(stored, ownerContent)) return stored;
    }
    ownerContent ??= this.triggerContentForRow(row);
    const outcome = this.summaryForRun(row);
    if (outcome) {
      return normalizeActivitySummaryText(
        deriveActivitySummary({
          assistantContent: outcome,
          title,
          ownerContent,
        }),
      );
    }
    return row.status === "completed"
      ? normalizeActivitySummaryText(
          deriveActivitySummary({ title, ownerContent }),
        )
      : null;
  }

  summaryForRun(row: RunRow): string | null {
    if (row.summary && row.summary.trim().length > 0) return row.summary;
    if (row.status === "completed") {
      const content = this.latestAssistantSummary(row.id);
      if (content) {
        const summary = summarizeRunText(content);
        if (summary) return summary;
      }
    }
    return null;
  }

  latestAssistantSummary(runId: string): string | null {
    const row = this.db
      .select({ content: messages.content })
      .from(messages)
      .where(and(eq(messages.runId, runId), eq(messages.role, "assistant")))
      .orderBy(desc(messages.id))
      .all()
      .find((item) => item.content.trim().length > 0);
    return row?.content ?? null;
  }

  ownerContentForRun(runId: string): string {
    const row = this.getRunRow(runId);
    if (!row || row.triggerMessageId === null) return "";
    const trigger = this.db
      .select({ content: messages.content })
      .from(messages)
      .where(eq(messages.id, row.triggerMessageId))
      .get();
    return trigger?.content ?? "";
  }

  mainToolStepDetails(runId: string): string[] {
    return this.db
      .select()
      .from(runSteps)
      .where(eq(runSteps.runId, runId))
      .orderBy(asc(runSteps.stepIndex), asc(runSteps.id))
      .all()
      .filter(
        (step) =>
          step.subagentIndex === null &&
          step.kind === "tool" &&
          step.status === "completed" &&
          Boolean(step.detail?.trim()),
      )
      .map((step) => step.detail ?? "");
  }

  completionFor(
    runId: string,
    row: RunRow,
  ): {
    rawSummary: string | null;
    summary: string | null;
    ownerContent: string;
    fallbackTitle: string;
    activitySummary: string;
  } {
    const rawSummary = this.latestAssistantSummary(runId);
    const summary = rawSummary ? summarizeRunText(rawSummary) : null;
    const ownerContent = this.ownerContentForRun(runId);
    const fallbackTitle = this.titleForRun(row);
    const activitySummary = deriveActivitySummary({
      assistantContent: rawSummary,
      stepDetails: this.mainToolStepDetails(runId),
      title: fallbackTitle,
      ownerContent,
    });
    return {
      rawSummary,
      summary,
      ownerContent,
      fallbackTitle,
      activitySummary,
    };
  }

  activityDto(row: RunRow, threadTitle: string | null = null): ActivityDto {
    const createdAt = new Date(row.createdAt);
    const title = this.titleForRun(row);
    return {
      runId: row.id,
      threadId: row.threadId,
      threadTitle,
      title,
      activitySummary: this.activitySummaryForRun(row, title),
      statusPhrase: row.statusPhrase ?? null,
      summary: this.summaryForRun(row),
      status: row.status as RunStatus,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      createdAt: createdAt.toISOString(),
      startedAt:
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
    };
  }

  scheduleRunSummaryRefinement(input: RunActivitySummaryInput): void {
    const promise = this.refineRunActivitySummary(input)
      .catch(() => undefined)
      .finally(() => {
        this.pendingRunSummaries.delete(promise);
      });
    this.pendingRunSummaries.add(promise);
  }

  async waitForRunSummaries(): Promise<void> {
    while (this.pendingRunSummaries.size > 0) {
      await Promise.all([...this.pendingRunSummaries]);
    }
  }

  private async refineRunActivitySummary(
    input: RunActivitySummaryInput,
  ): Promise<void> {
    if (this.isClosed()) return;
    const run = this.getRunRow(input.runId);
    if (!run || run.status !== "completed") return;
    let route: ReturnType<ModelSettingsService["resolveRoute"]>;
    try {
      const memoryRoute = this.models.getRoute("memory");
      route = memoryRoute.configured
        ? this.models.resolveRoute("memory")
        : this.models.resolveRoute("reasoning");
    } catch {
      return;
    }
    const toolDetails = this.mainToolStepDetails(input.runId);
    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(),
      ACTIVITY_SUMMARY_TIMEOUT_MS,
    );
    timer.unref?.();
    let raw = "";
    try {
      for await (const event of this.gateway.stream({
        role: route.role,
        provider: route.provider,
        model: route.model,
        threadId: input.threadId,
        runId: input.runId,
        routineId: input.routineId,
        step: 0,
        purpose: "activity_summary",
        signal: timeout.signal,
        messages: [
          {
            role: "system",
            content:
              'You create a concise Simplified Chinese Activity summary for a completed Run. Return ONLY a compact JSON object: {"title":"...","summary":"..."}. title: 6-16 Chinese characters, action-oriented task title, never copy the Owner\'s raw message verbatim. summary: one short sentence (max 60 Chinese characters) describing the concrete outcome or action performed, no markdown, no quotes.',
          },
          {
            role: "user",
            content: `Owner request:\n${input.ownerContent.slice(0, ACTIVITY_SUMMARY_CONTEXT_CHARS)}\n\nAssistant outcome:\n${input.assistantContent.slice(0, ACTIVITY_SUMMARY_CONTEXT_CHARS)}\n\nTool outcomes:\n${toolDetails.join("\n").slice(0, ACTIVITY_SUMMARY_CONTEXT_CHARS)}`,
          },
        ],
      })) {
        if (this.isClosed() || timeout.signal.aborted) return;
        if (event.type === "text-delta") {
          raw += event.text;
        } else if (event.type === "done") {
          if (event.usage.inputTokens > 0 || event.usage.outputTokens > 0) {
            this.usage.record({
              provider: route.provider,
              model: route.model,
              role: route.role,
              threadId: input.threadId,
              runId: input.runId,
              routineId: input.routineId,
              inputTokens: event.usage.inputTokens,
              outputTokens: event.usage.outputTokens,
            });
          }
        }
      }
    } catch {
      return;
    } finally {
      clearTimeout(timer);
    }
    if (this.isClosed()) return;
    const parsed = parseGeneratedActivitySummary(raw, {
      ownerContent: input.ownerContent,
      fallbackTitle: input.fallbackTitle,
    });
    if (!parsed) return;
    const fresh = this.getRunRow(input.runId);
    if (!fresh || fresh.status !== "completed") return;
    const nextTitle = parsed.title ?? fresh.title;
    const nextSummary =
      parsed.summary ?? fresh.activitySummary ?? input.heuristicSummary;
    if (nextTitle === fresh.title && nextSummary === fresh.activitySummary) {
      return;
    }
    this.db
      .update(runs)
      .set({
        title: nextTitle,
        activitySummary: nextSummary,
      })
      .where(eq(runs.id, input.runId))
      .run();
    this.onRunUpdated(input.runId);
    this.onActivityUpdated(input.runId);
  }

  scheduleSideTitleRefinement(input: SideTitleRefinementInput): void {
    const promise = this.refineSideTitle(input)
      .catch(() => undefined)
      .finally(() => {
        this.pendingTitleRefinements.delete(promise);
      });
    this.pendingTitleRefinements.add(promise);
  }

  async waitForSideTitles(): Promise<void> {
    while (this.pendingTitleRefinements.size > 0) {
      await Promise.all([...this.pendingTitleRefinements]);
    }
  }

  private async refineSideTitle(input: SideTitleRefinementInput): Promise<void> {
    if (this.isClosed()) return;
    let route: ReturnType<ModelSettingsService["resolveRoute"]>;
    try {
      const memoryRoute = this.models.getRoute("memory");
      route = memoryRoute.configured
        ? this.models.resolveRoute("memory")
        : this.models.resolveRoute("reasoning");
    } catch {
      return;
    }
    let raw = "";
    try {
      for await (const event of this.gateway.stream({
        role: route.role,
        provider: route.provider,
        model: route.model,
        threadId: input.threadId,
        runId: input.runId,
        step: 0,
        messages: [
          {
            role: "system",
            content:
              "You create a concise Chinese title (4 to 12 Chinese characters) for a side chat from the Owner's first message. Return ONLY the title, without quotes, markdown, punctuation or explanation.",
          },
          { role: "user", content: input.content.slice(0, 1_200) },
        ],
      })) {
        if (this.isClosed()) return;
        if (event.type === "text-delta") {
          raw += event.text;
        } else if (event.type === "done") {
          this.usage.record({
            provider: route.provider,
            model: route.model,
            role: route.role,
            threadId: input.threadId,
            runId: input.runId,
            routineId: null,
            inputTokens: event.usage.inputTokens,
            outputTokens: event.usage.outputTokens,
          });
        }
      }
    } catch {
      return;
    }
    const title = sanitizeGeneratedSideTitle(raw);
    if (!title) return;
    const fresh = this.db
      .select()
      .from(threads)
      .where(eq(threads.id, input.threadId))
      .get();
    if (
      !fresh ||
      fresh.kind !== "side" ||
      fresh.titleManuallySet ||
      fresh.title !== input.provisionalTitle
    ) {
      return;
    }
    const now = this.nowMs();
    this.db
      .update(threads)
      .set({ title, updatedAt: now })
      .where(eq(threads.id, input.threadId))
      .run();
    this.onThreadUpdated(input.threadId);
  }
}
