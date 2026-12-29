import { randomUUID } from "node:crypto";
import type { GoalDto, IdeaGenerateRequest } from "@muse/shared";
import { AppError } from "../errors.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ResolvedModelRoute } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";

export interface SeedIdea {
  category: string;
  title: string;
  description: string;
  prompt: string;
}

export const STARTER_IDEAS: readonly SeedIdea[] = [
  {
    category: "日常生活",
    title: "把每周账单整理成清晰清单",
    description:
      "把邮件里的账单、订阅和到期提醒汇总成一份每周清单，避免遗漏扣费。",
    prompt: "帮我把本周的账单、订阅和到期提醒整理成清晰清单。",
  },
  {
    category: "日常生活",
    title: "规划一周健康晚餐",
    description: "结合冰箱食材与饮食偏好，生成一周晚餐计划与购物清单。",
    prompt: "帮我根据饮食偏好规划一周健康晚餐，并整理购物清单。",
  },
  {
    category: "效率提升",
    title: "把收件箱整理成每日行动清单",
    description: "每天早上汇总邮件、日程与待办，标出需要优先回复的事项。",
    prompt: "每天早上帮我整理收件箱，并生成今日行动清单。",
  },
  {
    category: "效率提升",
    title: "每周复盘时间都花在哪里",
    description: "汇总本周任务与日程，找出可以压缩或自动化的重复事项。",
    prompt: "帮我复盘本周时间分配，并提出可以自动化的重复事项。",
  },
  {
    category: "学习成长",
    title: "为想学的主题生成一周学习计划",
    description: "把零散资料整理成循序渐进的每日学习任务与复盘问题。",
    prompt: "帮我为一个感兴趣的主题制定一周学习计划。",
  },
  {
    category: "财务管理",
    title: "追踪固定订阅与续费日期",
    description: "整理所有周期性订阅，提前提醒即将续费的项目。",
    prompt: "帮我整理所有周期性订阅，并在续费前提醒我。",
  },
  {
    category: "健康生活",
    title: "建立可持续的运动与睡眠节奏",
    description: "根据目标与日程安排轻量运动、拉伸和规律作息提醒。",
    prompt: "帮我制定可持续的运动与睡眠节奏，并定期回顾执行情况。",
  },
];

export function extractJsonArray(text: string): unknown[] {
  let source = text.trim();
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) source = fenced[1].trim();
  const start = source.indexOf("[");
  const end = source.lastIndexOf("]");
  if (start !== -1 && end > start) {
    source = source.slice(start, end + 1);
  }
  const parsed: unknown = JSON.parse(source);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.ideas)) return record.ideas;
  }
  return [];
}

export function normalizeGeneratedIdeaCandidates(
  parsed: readonly unknown[],
  options: { defaultCategory?: string; limit: number },
): SeedIdea[] {
  const candidates: SeedIdea[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!title) continue;
    const description =
      typeof record.description === "string" ? record.description.trim() : "";
    const prompt =
      typeof record.prompt === "string" && record.prompt.trim()
        ? record.prompt.trim()
        : title;
    const category =
      typeof record.category === "string" && record.category.trim()
        ? record.category.trim()
        : (options.defaultCategory ?? "个性化推荐");
    candidates.push({ category, title, description, prompt });
    if (candidates.length >= options.limit) break;
  }
  return candidates;
}

export interface IdeaGenerationPromptInput {
  count: number;
  category?: string;
  focus?: string;
  memoriesMarkdown: string;
  goals: readonly GoalDto[];
  existingTitles: readonly string[];
}

export function buildIdeaGenerationMessages(
  input: IdeaGenerationPromptInput,
): LlmConversationMessage[] {
  const goalSummary = input.goals
    .map(
      (goal) =>
        `- [${goal.status}/${goal.category}] ${goal.title}${goal.description ? `：${goal.description}` : ""}`,
    )
    .join("\n");
  const existingSummary = input.existingTitles
    .map((title) => `- ${title}`)
    .join("\n");
  return [
    {
      role: "system",
      content:
        `你是 Muse，主人的个人 AI 助理。请结合主人的长期记忆与目标，用简体中文提出 ${input.count} 个新的、可立即着手执行的个性化点子。\n` +
        "只返回 JSON 数组，不要解释。每个元素包含 category、title、description、prompt 四个字符串字段。\n" +
        "不要重复已有点子，不要使用英文模板，每个点子都要具体且贴合主人的记忆或目标。",
    },
    {
      role: "user",
      content: [
        `请生成 ${input.count} 个新点子。`,
        input.category ? `偏好分类：${input.category}` : "",
        input.focus ? `参考方向：${input.focus}` : "",
        input.memoriesMarkdown
          ? `关于主人的记忆：\n${input.memoriesMarkdown}`
          : "目前还没有长期记忆。",
        goalSummary ? `主人的目标：\n${goalSummary}` : "目前还没有设定目标。",
        existingSummary ? `已有点子（避免重复）：\n${existingSummary}` : "",
      ]
        .filter((part) => part.trim().length > 0)
        .join("\n\n"),
    },
  ];
}

export interface GenerateIdeasWithLlmInput {
  route: ResolvedModelRoute;
  gateway: LlmGateway;
  usage?: UsageService;
  request: IdeaGenerateRequest;
  memoriesMarkdown: string;
  goals: readonly GoalDto[];
  existingTitles: readonly string[];
}

export async function generateIdeasWithLlm(
  input: GenerateIdeasWithLlmInput,
): Promise<SeedIdea[]> {
  const count = input.request.count ?? 4;
  const messages = buildIdeaGenerationMessages({
    count,
    category: input.request.category,
    focus: input.request.focus,
    memoriesMarkdown: input.memoriesMarkdown,
    goals: input.goals,
    existingTitles: input.existingTitles,
  });
  const runId = `ideas_${randomUUID()}`;
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    for await (const event of input.gateway.stream({
      role: input.route.role,
      provider: input.route.provider,
      model: input.route.model,
      threadId: "main",
      runId,
      step: 0,
      messages,
    })) {
      if (event.type === "text-delta") text += event.text;
      else if (event.type === "done") {
        inputTokens = event.usage.inputTokens;
        outputTokens = event.usage.outputTokens;
      }
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      502,
      "IDEA_GENERATION_FAILED",
      `Unable to generate ideas: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  input.usage?.record({
    provider: input.route.provider,
    model: input.route.model,
    role: "reasoning",
    threadId: "main",
    runId,
    inputTokens,
    outputTokens,
  });
  let parsed: unknown[];
  try {
    parsed = extractJsonArray(text);
  } catch {
    throw new AppError(
      502,
      "IDEA_GENERATION_FAILED",
      "The model returned an invalid ideas payload.",
    );
  }
  const candidates = normalizeGeneratedIdeaCandidates(parsed, {
    defaultCategory: input.request.category,
    limit: count,
  });
  if (candidates.length === 0) {
    throw new AppError(
      502,
      "IDEA_GENERATION_FAILED",
      "The model did not return any usable ideas.",
    );
  }
  return candidates;
}
