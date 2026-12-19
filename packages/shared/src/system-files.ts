import { z } from "zod";

export const SYSTEM_FILE_NAMES = [
  "AGENTS.md",
  "HEARTBEAT.md",
  "IDENTITY.md",
  "MEMORY.md",
  "PROACTIVE_PREFERENCES.md",
  "SOUL.md",
  "TOOLS.md",
  "USER.md",
] as const;

export type SystemFileName = (typeof SYSTEM_FILE_NAMES)[number];

export interface SystemFileDefinition {
  name: SystemFileName;
  description: string;
}

export const SYSTEM_FILE_DEFINITIONS: readonly SystemFileDefinition[] = [
  {
    name: "AGENTS.md",
    description: "代理运行与协作的通用约定，会在每次推理时注入系统上下文。",
  },
  {
    name: "HEARTBEAT.md",
    description: "每 30 分钟巡检一次的待办清单；去除注释与标题后为空时静默跳过。",
  },
  {
    name: "IDENTITY.md",
    description: "代理的名称、身份与自我认知设定。",
  },
  {
    name: "MEMORY.md",
    description: "与 Memory 库双向同步的 Markdown 视图，可直接编辑并回写。",
  },
  {
    name: "PROACTIVE_PREFERENCES.md",
    description: "主动行动、提醒与巡检的偏好设置。",
  },
  {
    name: "SOUL.md",
    description: "代理的人格、语气与行为边界，与 Assistant Profile 的 SOUL 双向同步。",
  },
  {
    name: "TOOLS.md",
    description: "可用工具、连接器与沙箱能力的使用说明。",
  },
  {
    name: "USER.md",
    description: "关于主人（Owner）的长期档案、偏好与重要背景。",
  },
];

export const SYSTEM_FILE_PROMPT_NAMES = [
  "SOUL.md",
  "IDENTITY.md",
  "USER.md",
  "PROACTIVE_PREFERENCES.md",
  "AGENTS.md",
  "TOOLS.md",
] as const;

export const PROTECTED_SYSTEM_FILE_NAMES = [
  "SOUL.md",
  "IDENTITY.md",
  "AGENTS.md",
] as const satisfies readonly SystemFileName[];

export function isSystemFileName(value: string): value is SystemFileName {
  return (SYSTEM_FILE_NAMES as readonly string[]).includes(value);
}

export function normalizeSystemFileName(raw: string): SystemFileName | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const base = trimmed.split(/[\\/]/).pop() ?? trimmed;
  if (isSystemFileName(base)) return base;
  return (
    SYSTEM_FILE_NAMES.find(
      (name) => name.toLowerCase() === base.toLowerCase(),
    ) ?? null
  );
}

export function systemFileDescription(name: SystemFileName): string {
  return (
    SYSTEM_FILE_DEFINITIONS.find((item) => item.name === name)?.description ??
    ""
  );
}

export type SystemFileEntryKind = "file" | "directory";

export interface SystemFileEntryDto {
  name: string;
  path: string;
  kind: SystemFileEntryKind;
  size: number | null;
  updatedAt: string | null;
  description: string | null;
  editable: boolean;
  isCore: boolean;
}

export interface SystemFilesListResponse {
  files: SystemFileEntryDto[];
}

export interface SystemFileContentResponse {
  name: string;
  path: string;
  kind: SystemFileEntryKind;
  content: string;
  isBinary: boolean;
  mimeType: string;
  size: number;
  truncated: boolean;
  updatedAt: string | null;
  description: string | null;
  editable: boolean;
  isCore: boolean;
}

export const systemFileWriteRequestSchema = z.object({
  path: z.string().trim().min(1, "Path is required").max(4_096),
  content: z.string().max(1_000_000, "File content is too large"),
});

export type SystemFileWriteRequest = z.infer<
  typeof systemFileWriteRequestSchema
>;
