import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  SystemFileContentResponse,
  SystemFileEntryDto,
} from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { translateError } from "../lib/i18n";
import { downloadTextFile, triggerDownload } from "../lib/download";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function sortEntries(entries: SystemFileEntryDto[]): SystemFileEntryDto[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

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
  openFolder: (entry: SystemFileEntryDto) => Promise<void>;
  browseUp: () => Promise<void>;
  closeDocument: () => void;
  save: () => Promise<boolean>;
  revert: () => void;
  download: () => void;
  remove: () => Promise<boolean>;
  removeEntry: (entry: SystemFileEntryDto) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function useSystemFiles(): SystemFilesController {
  const [entries, setEntries] = useState<SystemFileEntryDto[]>([]);
  const [folderHistory, setFolderHistory] = useState<string[]>(["."]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeEntry, setActiveEntry] = useState<SystemFileEntryDto | null>(null);
  const [documentState, setDocumentState] =
    useState<SystemFileContentResponse | null>(null);
  const [draft, setDraftState] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const mountedRef = useRef(true);

  const folderPath = folderHistory[folderHistory.length - 1] ?? ".";

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      if (folderPath === ".") {
        const result = await api.systemFiles();
        if (!mountedRef.current) return;
        setEntries(sortEntries(result.files));
      } else {
        const result = await api.sandboxFiles(folderPath);
        if (!mountedRef.current) return;
        const mapped: SystemFileEntryDto[] = result.entries.map((entry) => {
          const isDirectory = entry.kind === "directory";
          return {
            name: entry.name,
            path: folderPath === "." ? entry.name : `${folderPath}/${entry.name}`,
            kind: isDirectory ? "directory" : "file",
            size: isDirectory ? null : entry.size,
            updatedAt: null,
            description: isDirectory ? "Sandbox 工作区目录" : null,
            editable: !isDirectory,
            isCore: false,
          };
        });
        setEntries(sortEntries(mapped));
      }
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [folderPath]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  const openEntry = useCallback(async (entry: SystemFileEntryDto) => {
    if (entry.kind === "directory") return;
    setActiveEntry(entry);
    setError(null);
    setDocumentState(null);
    try {
      const content = await api.systemFileContent(entry.path);
      if (!mountedRef.current) return;
      setDocumentState(content);
      setDraftState(content.isBinary ? "" : content.content);
      setSavedContent(content.isBinary ? "" : content.content);
      setRevision((value) => value + 1);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    }
  }, []);

  const openFolder = useCallback(async (entry: SystemFileEntryDto) => {
    const next = entry.path;
    setFolderHistory((current) => [...current, next]);
    setActiveEntry(null);
    setDocumentState(null);
  }, []);

  const browseUp = useCallback(async () => {
    setFolderHistory((current) =>
      current.length > 1 ? current.slice(0, -1) : current,
    );
    setActiveEntry(null);
    setDocumentState(null);
  }, []);

  const closeDocument = useCallback(() => {
    setActiveEntry(null);
    setDocumentState(null);
    setDraftState("");
    setSavedContent("");
    setError(null);
  }, []);

  const setDraft = useCallback((content: string) => {
    setDraftState(content);
  }, []);

  const isEditing = Boolean(
    documentState && !documentState.isBinary && documentState.editable,
  );
  const dirty = isEditing && draft !== savedContent;
  const canDelete = Boolean(documentState && !documentState.isCore);

  const save = useCallback(async (): Promise<boolean> => {
    if (!documentState || documentState.isBinary || !documentState.editable) {
      return false;
    }
    if (saving) return false;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveSystemFileContent(
        documentState.path,
        draft,
      );
      if (!mountedRef.current) return false;
      setDocumentState(saved);
      setSavedContent(draft);
      setSaving(false);
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught));
      setSaving(false);
      return false;
    }
  }, [documentState, draft, saving]);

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
    if (!documentState || documentState.isCore) return false;
    setError(null);
    try {
      await api.deleteSandboxFile(documentState.path);
      if (!mountedRef.current) return false;
      setActiveEntry(null);
      setDocumentState(null);
      await refresh();
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught));
      return false;
    }
  }, [documentState, refresh]);

  const removeEntry = useCallback(async (entry: SystemFileEntryDto): Promise<boolean> => {
    if (entry.isCore || entry.kind === "directory") return false;
    setError(null);
    try {
      await api.deleteSandboxFile(entry.path);
      if (!mountedRef.current) return false;
      if (documentState?.path === entry.path) {
        setActiveEntry(null);
        setDocumentState(null);
      }
      await refresh();
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setError(errorMessage(caught));
      return false;
    }
  }, [documentState?.path, refresh]);

  useEffect(() => {
    if (!dirty || saving) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 1_500);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, save]);

  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isEditing, save]);

  const memo = useMemo(
    () => ({
      entries,
      folderPath,
      loading,
      error,
      activeEntry,
      document: documentState,
      draft,
      dirty,
      saving,
      revision,
      isEditing,
      canDelete,
      setDraft,
      openEntry,
      openFolder,
      browseUp,
      closeDocument,
      save,
      revert,
      download,
      remove,
      removeEntry,
      refresh,
    }),
    [
      entries,
      folderPath,
      loading,
      error,
      activeEntry,
      documentState,
      draft,
      dirty,
      saving,
      revision,
      isEditing,
      canDelete,
      setDraft,
      openEntry,
      openFolder,
      browseUp,
      closeDocument,
      save,
      revert,
      download,
      remove,
      removeEntry,
      refresh,
    ],
  );
  return memo;
}
