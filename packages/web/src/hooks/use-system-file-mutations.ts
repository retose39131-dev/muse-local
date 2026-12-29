import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import type {
  SystemFileContentResponse,
  SystemFileEntryDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError } from "../lib/i18n";
import { downloadTextFile, triggerDownload } from "../lib/download";
import {
  canDeleteSystemFileTarget,
  isEditableSystemFile,
  mapSandboxEntriesToSystemFiles,
  sortEntries,
  validateNewSystemFileName,
  type DeleteSystemFileTarget,
  type SystemFileNameValidation,
} from "../lib/system-file-helpers";

export {
  canDeleteSystemFileTarget,
  isEditableSystemFile,
  mapSandboxEntriesToSystemFiles,
  sortEntries,
  validateNewSystemFileName,
  type DeleteSystemFileTarget,
  type SystemFileNameValidation,
};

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

  const isEditing = isEditableSystemFile(documentState);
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
    if (!documentState || !isEditableSystemFile(documentState)) {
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
  }, [documentRef, documentState, draft, mountedRef, setDocumentState, setError]);

  const createFile = useCallback(
    async (fileName: string): Promise<boolean> => {
      if (mutatingRef.current) return false;
      const validation = validateNewSystemFileName(fileName, folderPath, entries);
      if (!validation.ok) {
        setError(translateError(validation.errorKey));
        return false;
      }
      const activePathBefore = documentRef.current?.path ?? null;
      mutatingRef.current = true;
      setError(null);
      try {
        const saved = await api.saveSystemFileContent(validation.targetPath, "");
        if (!mountedRef.current) return false;
        if ((documentRef.current?.path ?? null) === activePathBefore) {
          applyContent(saved);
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
    [applyContent, documentRef, entries, folderPath, mountedRef, refresh, setError],
  );

  const revert = useCallback(() => {
    setDraftState(savedContent);
    setError(null);
    setRevision((value) => value + 1);
  }, [savedContent, setError]);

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

  const deletePath = useCallback(
    async (targetPath: string, clearOnlyIfActive: boolean): Promise<boolean> => {
      if (mutatingRef.current) return false;
      mutatingRef.current = true;
      setError(null);
      try {
        await api.deleteSandboxFile(targetPath);
        if (!mountedRef.current) return false;
        if (!clearOnlyIfActive || documentRef.current?.path === targetPath) {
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

  const remove = useCallback(async (): Promise<boolean> => {
    if (!documentState || documentState.isCore) return false;
    return deletePath(documentState.path, true);
  }, [deletePath, documentState]);

  const removeEntry = useCallback(
    async (entry: DeleteSystemFileTarget): Promise<boolean> => {
      if (!canDeleteSystemFileTarget(entry)) return false;
      return deletePath(entry.path, true);
    },
    [deletePath],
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
      draft, dirty, dirtyRef, saving, revision, isEditing, canDelete,
      setDraft, applyContent, resetDraft, save, revert, download,
      createFile, remove, removeEntry,
    }),
    [
      draft, dirty, saving, revision, isEditing, canDelete,
      setDraft, applyContent, resetDraft, save, revert, download,
      createFile, remove, removeEntry,
    ],
  );
}
