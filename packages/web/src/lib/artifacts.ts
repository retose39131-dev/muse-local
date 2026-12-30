import { normalizeMimeType, type ArtifactDto } from "@muse/shared";

/** Text/HTML artifacts are interactive Spaces per the Muse artifact contract. */
export function isHtmlArtifact(
  artifact: Pick<ArtifactDto, "mimeType"> & Partial<Pick<ArtifactDto, "fileName">>,
): boolean {
  if (normalizeMimeType(artifact.mimeType) === "text/html") return true;
  const fileName = artifact.fileName?.trim().toLowerCase() ?? "";
  return fileName.endsWith(".html") || fileName.endsWith(".htm");
}
