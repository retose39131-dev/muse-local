import { useCallback, useEffect, useRef, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export interface UseArtifactDocumentOptions {
  onUpdated?: (artifact: ArtifactDto) => void;
}

export interface ArtifactDocumentController {
  content: string;
  setContent: (next: string) => void;
  dirty: boolean;
  revision: number;
  loading: boolean;
  saving: boolean;
  error: string | null;
  lastSavedAt: string | null;
  reload: (options?: { silent?: boolean }) => Promise<void>;
  save: (nextContent?: string) => Promise<ArtifactDto | null>;
  revert: () => void;
}

/**
 * Loads and persists Markdown Artifact text via `/api/artifacts/:id/content`.
 * StrictMode-safe: guards async completions with mountedRef, loadSeqRef, and busyRef.
 */
export function useArtifactDocument(
  artifact: ArtifactDto,
  options: UseArtifactDocumentOptions = {},
): ArtifactDocumentController {
  const { t } = useI18n();
  const [content, setContentState] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    artifact.updatedAt ?? null,
  );

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const contentRef = useRef(content);
  contentRef.current = content;
  const artifactIdRef = useRef(artifact.id);
  artifactIdRef.current = artifact.id;
  const onUpdatedRef = useRef(options.onUpdated);
  onUpdatedRef.current = options.onUpdated;
  const dirty = !loading && content !== savedContent;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const reload = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    const seq = ++loadSeqRef.current;
    const targetId = artifact.id;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const text = await api.artifactText(targetId);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (silent && dirtyRef.current) return;
      if (silent && text === contentRef.current) {
        setSavedContent(text);
        setError(null);
        return;
      }
      setContentState(text);
      setSavedContent(text);
      setRevision((value) => value + 1);
      setError(null);
    } catch (error) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setError(errorMessage(error));
    } finally {
      if (!silent && mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [artifact.id]);

  useEffect(() => {
    setLastSavedAt(artifact.updatedAt ?? null);
    void reload();
  }, [artifact.id, reload]);

  useRealtimeEvents(["artifact.updated"], (event) => {
    const updated =
      "artifact" in event &&
      event.artifact &&
      typeof event.artifact === "object" &&
      "id" in event.artifact
        ? (event.artifact as ArtifactDto)
        : null;
    if (!updated || updated.id !== artifactIdRef.current) return;
    if (updated.updatedAt) setLastSavedAt(updated.updatedAt);
    if (dirtyRef.current || busyRef.current) return;
    void reload({ silent: true });
  });

  const setContent = useCallback((next: string) => {
    setContentState(next);
    setError(null);
  }, []);

  const revert = useCallback(() => {
    setContentState(savedContent);
    setError(null);
    setRevision((value) => value + 1);
  }, [savedContent]);

  const save = useCallback(
    async (nextContent?: string): Promise<ArtifactDto | null> => {
      if (busyRef.current) return null;
      const targetId = artifactIdRef.current;
      const preSaveContent = contentRef.current;
      const payload = nextContent ?? preSaveContent;
      if (payload.length === 0) {
        setError(t("Document content cannot be empty."));
        return null;
      }
      busyRef.current = true;
      setSaving(true);
      setError(null);
      try {
        const result = await api.saveArtifactContent(targetId, {
          content: payload,
        });
        if (!mountedRef.current || artifactIdRef.current !== targetId) {
          return null;
        }
        if (nextContent !== undefined && contentRef.current === preSaveContent) {
          setContentState(payload);
        }
        setSavedContent(payload);
        setLastSavedAt(result.artifact.updatedAt ?? new Date().toISOString());
        onUpdatedRef.current?.(result.artifact);
        return result.artifact;
      } catch (error) {
        if (!mountedRef.current || artifactIdRef.current !== targetId) {
          return null;
        }
        setError(errorMessage(error));
        return null;
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setSaving(false);
      }
    },
    [t],
  );

  return {
    content,
    setContent,
    dirty,
    revision,
    loading,
    saving,
    error,
    lastSavedAt,
    reload,
    save,
    revert,
  };
}
