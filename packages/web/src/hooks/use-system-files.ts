import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  isSystemFileName,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { normalizeSystemFilePath } from "../lib/deep-link";
import { useRealtimeEvents } from "./use-realtime-events";
import {
  mapSandboxEntriesToSystemFiles,
  sortEntries,
  useSystemFileMutations,
  type DeleteSystemFileTarget,
} from "./use-system-file-mutations";

export { sortEntries, type DeleteSystemFileTarget };

export interface SystemFilesController {
  entries: SystemFileEntryDto[];
  folderPath: string;
  loading: boolean;
  error: string | null;
  activeEntry: SystemFileEntryDto | null;
  document: SystemFileContentResponse | null;
  draft: string;
  dirty: boolean;
  saving: boolean;
  revision: number;
  isEditing: boolean;
  canDelete: boolean;
  setDraft: (content: string) => void;
  openEntry: (entry: SystemFileEntryDto) => Promise<void>;
  openPath: (filePath: string) => Promise<boolean>;
  openFolder: (entry: SystemFileEntryDto) => Promise<void>;
  browseUp: () => Promise<void>;
  closeDocument: () => void;
  save: () => Promise<boolean>;
  revert: () => void;
  download: () => void;
  createFile: (fileName: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
  removeEntry: (entry: DeleteSystemFileTarget) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function useSystemFiles(): SystemFilesController {
  const [entries, setEntries] = useState<SystemFileEntryDto[]>([]);
  const [folderHistory, setFolderHistory] = useState<string[]>(["."]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeEntry, setActiveEntry] = useState<SystemFileEntryDto | null>(
    null,
  );
  const [documentState, setDocumentState] =
    useState<SystemFileContentResponse | null>(null);
  const mountedRef = useRef(true);
  const documentRef = useRef<SystemFileContentResponse | null>(null);
  const openSeqRef = useRef(0);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const folderPath = folderHistory[folderHistory.length - 1] ?? ".";

  const syncDocumentState = useCallback((content: SystemFileContentResponse) => {
    setActiveEntry({
      name: content.name,
      path: content.path,
      kind: content.kind,
      size: content.size,
      updatedAt: content.updatedAt,
      description: content.description,
      editable: content.editable,
      isCore: content.isCore,
    });
    setDocumentState(content);
    documentRef.current = content;
  }, []);

  const clearActiveDocument = useCallback(() => {
    openSeqRef.current += 1;
    setActiveEntry(null);
    setDocumentState(null);
    documentRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    setLoading(true);
    try {
      if (folderPath === ".") {
        const result = await api.systemFiles();
        if (!mountedRef.current || refreshSeqRef.current !== seq) return;
        setEntries(sortEntries(result.files));
      } else {
        const result = await api.sandboxFiles(folderPath);
        if (!mountedRef.current || refreshSeqRef.current !== seq) return;
        setEntries(
          sortEntries(mapSandboxEntriesToSystemFiles(folderPath, result.entries)),
        );
      }
      setError(null);
    } catch (caught) {
      if (!mountedRef.current || refreshSeqRef.current !== seq) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && refreshSeqRef.current === seq) setLoading(false);
    }
  }, [folderPath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    documentRef.current = documentState;
  }, [documentState]);

  const mutations = useSystemFileMutations({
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
  });

  const { applyContent, resetDraft, dirtyRef } = mutations;

  const openPath = useCallback(
    async (filePath: string): Promise<boolean> => {
      const normalized = normalizeSystemFilePath(filePath);
      if (!normalized) return false;
      const seq = ++openSeqRef.current;
      setActiveEntry({
        name: normalized.split("/").pop() || normalized,
        path: normalized,
        kind: "file",
        size: null,
        updatedAt: null,
        description: null,
        editable: true,
        isCore: isSystemFileName(normalized),
      });
      setError(null);
      setDocumentState(null);
      documentRef.current = null;
      try {
        const content = await api.systemFileContent(normalized);
        if (!mountedRef.current || openSeqRef.current !== seq) return false;
        applyContent(content);
        return true;
      } catch (caught) {
        if (!mountedRef.current || openSeqRef.current !== seq) return false;
        setActiveEntry(null);
        setError(errorMessage(caught));
        return false;
      }
    },
    [applyContent],
  );

  const openEntry = useCallback(
    async (entry: SystemFileEntryDto) => {
      if (entry.kind === "directory") return;
      await openPath(entry.path);
    },
    [openPath],
  );

  const openFolder = useCallback(
    async (entry: SystemFileEntryDto) => {
      setFolderHistory((current) => [...current, entry.path]);
      clearActiveDocument();
    },
    [clearActiveDocument],
  );

  const browseUp = useCallback(async () => {
    setFolderHistory((current) =>
      current.length > 1 ? current.slice(0, -1) : current,
    );
    clearActiveDocument();
  }, [clearActiveDocument]);

  const closeDocument = useCallback(() => {
    clearActiveDocument();
    resetDraft();
    setError(null);
  }, [clearActiveDocument, resetDraft]);

  useRealtimeEvents(["system_file.updated"], (event) => {
    const path = typeof event.path === "string" ? event.path : null;
    if (!path) return;
    void refresh();
    const current = documentRef.current;
    if (!current || current.path !== path || dirtyRef.current) return;
    const seq = openSeqRef.current;
    void api
      .systemFileContent(path)
      .then((content) => {
        if (!mountedRef.current || openSeqRef.current !== seq) return;
        applyContent(content);
      })
      .catch(() => undefined);
  });

  return useMemo(
    () => ({
      entries, folderPath, loading, error, activeEntry, document: documentState,
      draft: mutations.draft, dirty: mutations.dirty, saving: mutations.saving,
      revision: mutations.revision, isEditing: mutations.isEditing, canDelete: mutations.canDelete,
      setDraft: mutations.setDraft, openEntry, openPath, openFolder, browseUp, closeDocument,
      save: mutations.save, revert: mutations.revert, download: mutations.download,
      createFile: mutations.createFile, remove: mutations.remove, removeEntry: mutations.removeEntry, refresh,
    }),
    [entries, folderPath, loading, error, activeEntry, documentState, mutations, openEntry, openPath, openFolder, browseUp, closeDocument, refresh],
  );
}
