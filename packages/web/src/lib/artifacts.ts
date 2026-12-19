import { normalizeMimeType, type ArtifactDto } from "@muse/shared";

/** Text/HTML artifacts are interactive Spaces per the Muse artifact contract. */
export function isHtmlArtifact(
  artifact: Pick<ArtifactDto, "mimeType">,
): boolean {
  return normalizeMimeType(artifact.mimeType) === "text/html";
}
