import { useEffect, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { api } from "../lib/api";
import { isHtmlArtifact } from "../lib/artifacts";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useArtifactPreview(artifact: ArtifactDto) {
  const { t } = useI18n();
  const needsText =
    artifact.kind === "markdown" ||
    artifact.kind === "csv" ||
    artifact.kind === "code" ||
    isHtmlArtifact(artifact);
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(needsText);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsText) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .artifactText(artifact.id)
      .then((content) => {
        if (cancelled) return;
        setText(content);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(errorMessage(caught, "Unable to load Artifact preview"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.size, needsText, t]);

  return { text, loading, error, needsText };
}

export function useArtifactSnippet(artifact: ArtifactDto): string | null {
  const [snippet, setSnippet] = useState<string | null>(null);

  useEffect(() => {
    if (
      artifact.kind !== "markdown" &&
      artifact.kind !== "code" &&
      artifact.kind !== "csv"
    ) {
      return;
    }
    if (isHtmlArtifact(artifact)) return;
    let cancelled = false;
    api
      .artifactText(artifact.id)
      .then((text) => {
        if (!cancelled) setSnippet(text.slice(0, 320));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.kind, artifact.mimeType, artifact.size]);

  return snippet;
}

export function useArtifactHtml(artifact: ArtifactDto): string | null {
  const html = isHtmlArtifact(artifact);
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    if (!html) return;
    let cancelled = false;
    api
      .artifactText(artifact.id)
      .then((text) => {
        if (!cancelled) setContent(text);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artifact.id, html, artifact.size]);

  return html ? content : null;
}
