import {
  uiSidebarParamsSchema,
  type ArtifactDto,
  type SpaceIconId,
  type SpaceRuntimeKind,
  type UiSidebarParams,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage } from "../agent/tool-utils.js";
import { artifactAction } from "./artifact-workspace-publish.js";
import type { ArtifactService } from "./service.js";
import { isHtmlSpaceDto } from "./space-metadata-store.js";

export const UI_SIDEBAR_TOOL_NAME = "ui_sidebar";

export type SidebarArtifactsLike = Pick<
  ArtifactService,
  "list" | "get" | "updateMetadata"
> & {
  reorderSpaces?: ArtifactService["reorderSpaces"];
};

export type SidebarToolsInput =
  | SidebarArtifactsLike
  | { artifacts: SidebarArtifactsLike };

export interface SidebarSpaceSummary {
  id: string;
  title: string;
  icon: SpaceIconId | null;
  pinned: boolean;
  sortOrder: number | null;
  runtimeKind: SpaceRuntimeKind;
}

function resolveArtifacts(input: SidebarToolsInput): SidebarArtifactsLike {
  return "artifacts" in input ? input.artifacts : input;
}

function compareSidebarSpaces(a: ArtifactDto, b: ArtifactDto): number {
  const orderA =
    typeof a.sortOrder === "number" ? a.sortOrder : Number.POSITIVE_INFINITY;
  const orderB =
    typeof b.sortOrder === "number" ? b.sortOrder : Number.POSITIVE_INFINITY;
  if (orderA !== orderB) return orderA - orderB;

  const timeA = Date.parse(a.createdAt);
  const timeB = Date.parse(b.createdAt);
  const safeA = Number.isFinite(timeA) ? timeA : 0;
  const safeB = Number.isFinite(timeB) ? timeB : 0;
  if (safeA !== safeB) return safeB - safeA;

  return a.id.localeCompare(b.id);
}

function toSidebarSpaceSummary(dto: ArtifactDto): SidebarSpaceSummary {
  return {
    id: dto.id,
    title: dto.title,
    icon: dto.icon ?? null,
    pinned: dto.pinned ?? true,
    sortOrder: dto.sortOrder ?? null,
    runtimeKind: dto.runtimeKind ?? "static",
  };
}

function requireHtmlSpace(
  artifacts: SidebarArtifactsLike,
  artifactId: string,
): ArtifactDto {
  let existing: ArtifactDto;
  try {
    existing = artifacts.get(artifactId);
  } catch (error) {
    throw new ToolExecutionError(toolErrorMessage(error, { includeCode: true }));
  }
  if (!isHtmlSpaceDto(existing)) {
    throw new ToolExecutionError(
      `NOT_A_SPACE: Artifact "${existing.id}" (${existing.fileName}) is not an HTML Space`,
    );
  }
  return existing;
}

function extractTitleFromResult(result: unknown): string {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "";
  const record = result as Record<string, unknown>;
  const space = record.space;
  if (space && typeof space === "object" && !Array.isArray(space)) {
    const spaceTitle = (space as Record<string, unknown>).title;
    if (typeof spaceTitle === "string" && spaceTitle.trim()) {
      return spaceTitle.trim();
    }
  }
  if (typeof record.title === "string" && record.title.trim()) {
    return record.title.trim();
  }
  return "";
}

function describeSidebarStep(
  params: Record<string, unknown>,
  result?: unknown,
): string {
  const action = typeof params.action === "string" ? params.action : "";
  const title =
    extractTitleFromResult(result) ||
    (typeof params.title === "string" ? params.title.trim() : "");
  switch (action) {
    case "list":
      return "查看侧边栏空间";
    case "pin":
      return title ? `固定空间「${title}」到侧边栏` : "固定空间到侧边栏";
    case "unpin":
      return title ? `取消固定空间「${title}」` : "取消固定侧边栏空间";
    case "reorder":
      return "调整侧边栏空间顺序";
    case "set_icon":
      return title ? `更新空间「${title}」图标` : "更新侧边栏空间图标";
    case "rename":
      return title ? `重命名侧边栏空间为「${title}」` : "重命名侧边栏空间";
    default:
      return "管理侧边栏空间";
  }
}

function handleList(artifacts: SidebarArtifactsLike): Record<string, unknown> {
  const htmlSpaces = artifacts
    .list()
    .filter(isHtmlSpaceDto)
    .sort(compareSidebarSpaces)
    .map(toSidebarSpaceSummary);
  const pinnedSpaces = htmlSpaces.filter((space) => space.pinned);
  const unpinnedSpaces = htmlSpaces.filter((space) => !space.pinned);
  return {
    action: "list",
    pinnedSpaces,
    unpinnedSpaces,
    totalCount: htmlSpaces.length,
    summary: `侧边栏共有 ${pinnedSpaces.length} 个已固定空间，${unpinnedSpaces.length} 个未固定空间`,
  };
}

function handleReorder(
  artifacts: SidebarArtifactsLike,
  rawOrder: readonly string[] | undefined,
): Record<string, unknown> {
  const requestedIds: string[] = [];
  const seen = new Set<string>();
  for (const item of rawOrder ?? []) {
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    requestedIds.push(id);
  }
  if (requestedIds.length === 0) {
    throw new ToolExecutionError(
      "INVALID_ARGUMENTS: order must be a non-empty array of Space IDs",
    );
  }

  // Validate every requested Space before mutating any sortOrder.
  for (const id of requestedIds) {
    requireHtmlSpace(artifacts, id);
  }

  const remainingPinnedIds = artifacts
    .list()
    .filter(isHtmlSpaceDto)
    .sort(compareSidebarSpaces)
    .filter((dto) => (dto.pinned ?? true) && !seen.has(dto.id))
    .map((dto) => dto.id);

  const finalOrder = [...requestedIds, ...remainingPinnedIds];
  let updated: SidebarSpaceSummary[];
  try {
    if (typeof artifacts.reorderSpaces === "function") {
      updated = artifacts.reorderSpaces(finalOrder).map(toSidebarSpaceSummary);
    } else {
      updated = [];
      for (let index = 0; index < finalOrder.length; index += 1) {
        const id = finalOrder[index]!;
        const dto = artifacts.updateMetadata(id, { sortOrder: index });
        updated.push(toSidebarSpaceSummary(dto));
      }
    }
  } catch (error) {
    throw new ToolExecutionError(toolErrorMessage(error, { includeCode: true }));
  }

  return {
    action: "reorder",
    order: finalOrder,
    spaces: updated,
    summary: `已调整 ${finalOrder.length} 个侧边栏空间的顺序`,
  };
}

function executeSidebarAction(
  artifacts: SidebarArtifactsLike,
  data: UiSidebarParams,
): Record<string, unknown> {
  if (data.action === "list") return handleList(artifacts);
  if (data.action === "reorder") return handleReorder(artifacts, data.order);

  const artifactId = pickString(data as Record<string, unknown>, [
    "artifactId",
    "id",
  ]);
  if (!artifactId) {
    throw new ToolExecutionError("INVALID_ARGUMENTS: artifactId is required");
  }
  const existing = requireHtmlSpace(artifacts, artifactId);

  try {
    switch (data.action) {
      case "pin": {
        const updated = artifacts.updateMetadata(existing.id, { pinned: true });
        return {
          action: "pin",
          space: toSidebarSpaceSummary(updated),
          artifact: updated,
          summary: `已将空间「${updated.title}」固定到侧边栏`,
        };
      }
      case "unpin": {
        const updated = artifacts.updateMetadata(existing.id, { pinned: false });
        return {
          action: "unpin",
          space: toSidebarSpaceSummary(updated),
          artifact: updated,
          summary: `已取消固定空间「${updated.title}」`,
        };
      }
      case "set_icon": {
        if (data.icon === undefined) {
          throw new ToolExecutionError(
            "INVALID_ARGUMENTS: icon is required (SpaceIconId or null)",
          );
        }
        const updated = artifacts.updateMetadata(existing.id, { icon: data.icon });
        return {
          action: "set_icon",
          space: toSidebarSpaceSummary(updated),
          artifact: updated,
          summary:
            data.icon === null
              ? `已清除空间「${updated.title}」的图标`
              : `已将空间「${updated.title}」图标设为 ${data.icon}`,
        };
      }
      case "rename": {
        const title = data.title?.trim() ?? "";
        if (!title) {
          throw new ToolExecutionError("INVALID_ARGUMENTS: title is required");
        }
        const updated = artifacts.updateMetadata(existing.id, { title });
        return {
          action: "rename",
          space: toSidebarSpaceSummary(updated),
          artifact: updated,
          summary: `已将空间重命名为「${updated.title}」`,
        };
      }
    }
  } catch (error) {
    if (error instanceof ToolExecutionError) throw error;
    throw new ToolExecutionError(toolErrorMessage(error, { includeCode: true }));
  }
}

export function createSidebarAgentTools(input: SidebarToolsInput): AgentTool[] {
  const artifacts = resolveArtifacts(input);
  const tool: AgentTool = {
    name: UI_SIDEBAR_TOOL_NAME,
    description:
      "Inspect and manage HTML Spaces in the Owner's sidebar: list pinned/unpinned Spaces in display order, pin or unpin a Space, reorder Spaces deterministically, set/clear a Space's icon, or rename a Space.",
    paramsSchema: uiSidebarParamsSchema,
    buildAction(params) {
      const action = typeof params.action === "string" ? params.action : "";
      return artifactAction(
        UI_SIDEBAR_TOOL_NAME,
        action === "list" ? "read" : "write",
        params,
      );
    },
    describeStep(params, result) {
      return describeSidebarStep(params, result);
    },
    async execute(params) {
      const parsed = uiSidebarParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid ui_sidebar parameters"}`,
        );
      }
      return executeSidebarAction(artifacts, parsed.data);
    },
  };
  return [tool];
}
