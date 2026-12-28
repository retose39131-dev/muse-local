import type { AgentTool } from "../agent/tools.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { ArtifactService } from "./service.js";
import {
  createCreateDocumentTool,
  createCreateSpaceTool,
  createDeleteArtifactTool,
  createListArtifactsTool,
  createReadArtifactTool,
  createUpdateArtifactTool,
} from "./artifact-tool-helpers.js";

export { ARTIFACT_TOOL_NAMES } from "./artifact-tool-helpers.js";

export function createArtifactLibraryTools(
  artifacts: ArtifactService,
  sandbox: SandboxClientLike,
): AgentTool[] {
  return [
    createListArtifactsTool(artifacts),
    createReadArtifactTool(artifacts),
    createDeleteArtifactTool(artifacts),
    createCreateSpaceTool(artifacts, sandbox),
    createCreateDocumentTool(artifacts, sandbox),
    createUpdateArtifactTool(artifacts),
  ];
}
