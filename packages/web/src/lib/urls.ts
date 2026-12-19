export function artifactContentUrl(
  artifactId: string,
  download = false,
): string {
  return `/api/artifacts/${encodeURIComponent(artifactId)}/content${download ? "?download=1" : ""}`;
}

export function attachmentRawUrl(
  attachmentId: string,
  download = false,
): string {
  return `/api/attachments/${encodeURIComponent(attachmentId)}/raw${download ? "?download=1" : ""}`;
}

export function sandboxFileRawUrl(
  filePath: string,
  download = false,
): string {
  const query = new URLSearchParams({ path: filePath });
  if (download) query.set("download", "1");
  return `/api/sandbox/files/raw?${query.toString()}`;
}
