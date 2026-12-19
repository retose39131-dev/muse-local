import {
  Code2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Music2,
} from "lucide-react";
import type { ArtifactKind } from "@muse/shared";

export function artifactKindIcon(kind: ArtifactKind) {
  switch (kind) {
    case "image":
      return ImageIcon;
    case "audio":
      return Music2;
    case "video":
      return Film;
    case "csv":
      return FileSpreadsheet;
    case "code":
      return Code2;
    default:
      return FileText;
  }
}
