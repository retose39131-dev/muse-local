import type {
  BrowserSnapshotDto,
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
  RunStepDto,
  SubagentDetailDto,
  SubagentDto,
} from "@muse/shared";

export interface TimelineItem {
  id: string;
  step: RunStepDetailDto;
  subagentLabel?: string;
}

export interface ParsedModelDetail {
  reasoning: string | null;
  summaryText: string | null;
  toolCalls: RunStepDetailDto["toolCalls"];
  toolCallSummary: string | null;
  hasVisibleContent: boolean;
}

const EMPTY_MODEL_DETAIL: ParsedModelDetail = {
  reasoning: null,
  summaryText: null,
  toolCalls: [],
  toolCallSummary: null,
  hasVisibleContent: false,
};

export function parseModelDetail(
  raw: string | null | undefined,
): ParsedModelDetail {
  if (!raw) return { ...EMPTY_MODEL_DETAIL, toolCalls: [] };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid");
    }
    const reasoning =
      typeof parsed.reasoning === "string" && parsed.reasoning.trim().length > 0
        ? parsed.reasoning
        : null;
    const summaryText =
      typeof parsed.textPreview === "string" &&
      parsed.textPreview.trim().length > 0
        ? parsed.textPreview
        : null;
    const toolCalls: RunStepDetailDto["toolCalls"] = [];
    if (Array.isArray(parsed.toolCalls)) {
      for (const item of parsed.toolCalls) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const record = item as Record<string, unknown>;
        if (typeof record.name !== "string") continue;
        toolCalls.push({
          name: record.name,
          argumentsSummary:
            typeof record.argumentsSummary === "string"
              ? record.argumentsSummary
              : "",
        });
      }
    }
    const toolCallSummary =
      toolCalls.length > 0
        ? toolCalls
            .map((call) =>
              call.argumentsSummary
                ? `${call.name} ${call.argumentsSummary}`
                : call.name,
            )
            .join("\n")
        : null;
    return {
      reasoning,
      summaryText,
      toolCalls,
      toolCallSummary,
      hasVisibleContent: parsed.hasVisibleContent === true,
    };
  } catch {
    return { ...EMPTY_MODEL_DETAIL, toolCalls: [] };
  }
}

export function parseBrowserSnapshot(
  output: string | null | undefined,
): BrowserSnapshotDto | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.url !== "string" || typeof parsed.title !== "string") {
      return null;
    }
    return {
      url: parsed.url,
      title: parsed.title,
      text: typeof parsed.text === "string" ? parsed.text : null,
    };
  } catch {
    return null;
  }
}

export function enrichStep(step: RunStepDto): RunStepDetailDto {
  const incoming = step as RunStepDto & Partial<RunStepDetailDto>;
  const model = step.kind === "model" ? parseModelDetail(step.detail) : null;
  const reasoning = model?.reasoning ?? incoming.reasoning ?? null;
  const summaryText = model?.summaryText ?? incoming.summaryText ?? null;
  const toolCalls =
    model && model.toolCalls.length > 0
      ? model.toolCalls
      : (incoming.toolCalls ?? []);
  const toolCallSummary =
    model?.toolCallSummary ?? incoming.toolCallSummary ?? null;
  const hasVisibleContent =
    model?.hasVisibleContent === true || incoming.hasVisibleContent === true;
  const browserSnapshot =
    (step.iconKind === "browser"
      ? parseBrowserSnapshot(step.output)
      : null) ??
    incoming.browserSnapshot ??
    null;
  return {
    ...step,
    iconKind: step.iconKind ?? "tool",
    artifacts: incoming.artifacts ?? [],
    browserSnapshot,
    reasoning,
    summaryText,
    toolCallSummary,
    toolCalls,
    hasVisibleContent,
    isEmptyModelTurn:
      step.kind === "model" && step.status === "completed" && !step.error
        ? (incoming.isEmptyModelTurn ??
          (!reasoning && !hasVisibleContent && !summaryText))
        : false,
  };
}

export function mergeStepDetail(
  existing: RunStepDetailDto | undefined,
  incoming: RunStepDto,
): RunStepDetailDto {
  const enriched = enrichStep(incoming);
  if (!existing) return enriched;
  const reasoning = enriched.reasoning ?? existing.reasoning;
  const summaryText = enriched.summaryText ?? existing.summaryText;
  const toolCalls =
    enriched.toolCalls.length > 0 ? enriched.toolCalls : existing.toolCalls;
  const hasVisibleContent =
    enriched.hasVisibleContent || existing.hasVisibleContent;
  return {
    ...existing,
    ...incoming,
    iconKind: incoming.iconKind ?? existing.iconKind,
    artifacts:
      enriched.artifacts.length > 0 ? enriched.artifacts : existing.artifacts,
    browserSnapshot:
      enriched.browserSnapshot ?? existing.browserSnapshot,
    reasoning,
    summaryText,
    toolCallSummary:
      enriched.toolCallSummary ?? existing.toolCallSummary,
    toolCalls,
    hasVisibleContent,
    isEmptyModelTurn:
      incoming.kind === "model" &&
      incoming.status === "completed" &&
      !incoming.error &&
      !reasoning &&
      !hasVisibleContent &&
      !summaryText,
  };
}

export function mergeSteps(
  existing: RunStepDetailDto[],
  incoming: RunStepDto[],
): RunStepDetailDto[] {
  const merged = new Map(existing.map((step) => [step.id, step]));
  for (const step of incoming) {
    merged.set(step.id, mergeStepDetail(merged.get(step.id), step));
  }
  return [...merged.values()].sort(
    (a, b) => a.stepIndex - b.stepIndex || a.id - b.id,
  );
}

export function upsertSubagent(
  existing: SubagentDetailDto[],
  incoming: SubagentDto,
): SubagentDetailDto[] {
  const current = existing.find((agent) => agent.index === incoming.index);
  const next: SubagentDetailDto = current
    ? { ...current, ...incoming, steps: current.steps }
    : { ...incoming, steps: [] };
  const others = existing.filter((agent) => agent.index !== incoming.index);
  return [...others, next].sort((a, b) => a.index - b.index);
}

export function applyRunUpdatedToDetail(
  current: RunDetailResponse,
  run: RunDto,
): RunDetailResponse {
  const mainIncoming = run.steps.filter((step) => step.subagentIndex === null);
  const grouped = new Map<number, RunStepDto[]>();
  for (const step of run.steps) {
    if (step.subagentIndex === null) continue;
    const bucket = grouped.get(step.subagentIndex);
    if (bucket) bucket.push(step);
    else grouped.set(step.subagentIndex, [step]);
  }
  const subagents = current.subagents.map((agent) => {
    const incomingSteps = grouped.get(agent.index);
    return incomingSteps
      ? { ...agent, steps: mergeSteps(agent.steps, incomingSteps) }
      : agent;
  });
  return {
    ...current,
    run,
    title: run.title,
    summary: run.summary ?? current.summary,
    activitySummary: run.activitySummary,
    statusPhrase: run.statusPhrase,
    status: run.status,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    completedAt: run.completedAt,
    startedAt: run.startedAt,
    mainSteps: mergeSteps(current.mainSteps, mainIncoming),
    subagents,
  };
}
