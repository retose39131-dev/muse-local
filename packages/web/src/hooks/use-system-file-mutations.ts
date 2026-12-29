import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  isSystemFileName,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError } from "../lib/i18n";
import { downloadTextFile, triggerDownload } from "../lib/download";

export interface DeleteSystemFileTarget {
  name: string;
  path: string;
  kind: "file" | "directory";
  isCore: boolean;
}

export function sortEntries(entries: SystemFileEntryDto[]): SystemFileEntryDto[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function mapSandboxEntriesToSystemFiles(
  folderPath: string,
  entries: Array<{ name: string; kind: string; size: number | null }>,
): SystemFileEntryDto[] {
  return entries.map((entry) => {
    const isDirectory = entry.kind === "directory";
    return {
      name: entry.name,
      path: folderPath === "." ? entry.name : `${folderPath}/${entry.name}`,
      kind: isDirectory ? "directory" : "file",
      size: isDirectory ? null : entry.size,
      updatedAt: null,
      description: isDirectory ? translateError("Sandbox workspace directory") : null,
      editable: !isDirectory,
      isCore: false,
    };
  });
}

export function validateNewSystemFileName(
  fileName: string,
  folderPath: string,
  existingEntries: readonly SystemFileEntryDto[],
): { ok: true; targetPath: string } | { ok: false; errorKey: string } {
  const trimmed = fileName.trim();
  if (!trimmed) {
    return { ok: false, errorKey: "File name is required" };
  }
  if (/[\\/]|\.\./.test(trimmed)) {
    return { ok: false, errorKey: "File names cannot contain path separators" };
  }
  if (isSystemFileName(trimmed)) {
    return {
      ok: false,
      errorKey: "Core System Files already exist and cannot be recreated",
    };
  }
  const targetPath = folderPath === "." ? trimmed : `${folderPath}/${trimmed}`;
  if (existingEntries.some((entry) => entry.path === targetPath)) {
    return { ok: false, errorKey: "A file with this name already exists" };
  }
  return { ok: true, targetPath };
}

export interface UseSystemFileMutationsOptions {
  documentState: SystemFileContentResponse | null;
  entries: SystemFileEntryDto[];
  folderPath: string;
  error: string | null;
  mountedRef: MutableRefObject<boolean>;
  documentRef: MutableRefObject<SystemFileContentResponse | null>;
  syncDocumentState: (content: SystemFileContentResponse) => void;
  clearActiveDocument: () => void;
  setDocumentState: (content: SystemFileContentResponse | null) => void;
  setError: (error: string | null) => void;
  refresh: () => Promise<void>;
}

export function useSystemFileMutations({
  documentState,
  entries,
  folderPath,
  error,
  mountedRef,
  documentRef,
  syncDocumentState,
  clearActiveDocument,
  setDocumentState,
  setError,
  refresh,
}: UseSystemFileMutationsOptions) {
  const [draft, setDraftState] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const mutatingRef = useRef(false);
  const dirtyRef = useRef(false);

  const isEditing = Boolean(
    documentState && !documentState.isBinary && documentState.editable,
  );
  const dirty = isEditing && draft !== savedContent;
  const canDelete = Boolean(documentState && !documentState.isCore);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const applyContent = useCallback(
    (content: SystemFileContentResponse) => {
      syncDocumentState(content);
      const next = content.isBinary ? "" : content.content;
      setDraftState(next);
      setSavedContent(next);
      setRevision((value) => value + 1);
    },
    [syncDocumentState],
  );

  const resetDraft = useCallback(() => {
    setDraftState("");
    setSavedContent("");
  }, []);

  const setDraft = useCallback(
    (content: string) => {
      setDraftState(content);
      setError(null);
    },
    [setError],
  );

  const save = useCallback(async (): Promise<boolean> => {
    if (!documentState || documentState.isBinary || !documentState.editable) {
      return false;
    }
    if (savingRef.current) return false;
    const targetPath = documentState.path;
    const contentToSave = draft;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveSystemFileContent(targetPath, contentToSave);
      if (!mountedRef.current || documentRef.current?.path !== targetPath) {
        return false;
      }
      setDocumentState(saved);
      setSavedContent(contentToSave);
      return true;
    } catch (caught) {
      if (!mountedRef.current || documentRef.current?.path !== targetPath) {
        return false;
      }
      setError(errorMessage(caught));
      return false;
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }, [
    documentRef,
    documentState,
    draft,
    mountedRef,
    setDocumentState,
    setError,
  ]);

  const createFile = useCallback(
    async (fileName: string): Promise<boolean> => {
      const validation = validateNewSystemFileName(
        fileName,
        folderPath,
        entries,
      );
      if (!validation.ok) {
        setError(translateError(validation.errorKey));
        return false;
      }
      setError(null);
      try {
        const saved = await api.saveSystemFileContent(
          validation.targetPath,
          "",
        );
        if (!mountedRef.current) return false;
        applyContent(saved);
        await refresh();
        return true;
      } catch (caught) {
        if (!mountedRef.current) return false;
        setError(errorMessage(caught));
        return false;
      }
    },
    [applyContent, entries, folderPath, mountedRef, refresh, setError],
  );

  const revert = useCallback(() => {
    setDraftState(savedContent);
    setRevision((value) => value + 1);
  }, [savedContent]);

  const download = useCallback(() => {
    if (!documentState) return;
    if (documentState.isCore) {
      downloadTextFile(
        documentState.name,
        draft,
        `${documentState.mimeType || "text/markdown"};charset=utf-8`,
      );
    } else {
      triggerDownload(
        api.sandboxFileRawUrl(documentState.path, true),
        documentState.name,
      );
    }
  }, [documentState, draft]);

  const remove = useCallback(async (): Promise<boolean> => {
    if (!documentState || documentState.isCore || mutatingRef.current) return false;
    mutatingRef.current = true;
    setError(null);
    try {
      await api.deleteSandboxFile(documentState.path);
      if (!mountedRef.current) return false;
      clearActiveDocument();
      resetDraft();
      await refresh();
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught));
      return false;
    } finally {
      mutatingRef.current = false;
    }
  }, [clearActiveDocument, documentState, mountedRef, refresh, resetDraft, setError]);

  const removeEntry = useCallback(
    async (entry: DeleteSystemFileTarget): Promise<boolean> => {
      if (entry.isCore || entry.kind === "directory" || mutatingRef.current) return false;
      mutatingRef.current = true;
      setError(null);
      try {
        await api.deleteSandboxFile(entry.path);
        if (!mountedRef.current) return false;
        if (documentRef.current?.path === entry.path) {
          clearActiveDocument();
          resetDraft();
        }
        await refresh();
        return true;
      } catch (caught) {
        if (!mountedRef.current) return false;
        setError(errorMessage(caught));
        return false;
      } finally {
        mutatingRef.current = false;
      }
    },
    [clearActiveDocument, documentRef, mountedRef, refresh, resetDraft, setError],
  );

  useEffect(() => {
    if (!dirty || saving || error) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 1_500);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, error, save]);

  return useMemo(
    () => ({
      draft,
      dirty,
      dirtyRef,
      saving,
      revision,
      isEditing,
      canDelete,
      setDraft,
      applyContent,
      resetDraft,
      save,
      revert,
      download,
      createFile,
      remove,
      removeEntry,
    }),
    [
      draft,
      dirty,
      saving,
      revision,
      isEditing,
      canDelete,
      setDraft,
      applyContent,
      resetDraft,
      save,
      revert,
      download,
      createFile,
      remove,
      removeEntry,
    ],
  );
}
