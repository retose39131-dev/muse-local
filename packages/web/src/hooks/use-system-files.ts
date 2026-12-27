import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  isSystemFileName,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError } from "../lib/i18n";
import { normalizeSystemFilePath } from "../lib/deep-link";
import { downloadTextFile, triggerDownload } from "../lib/download";
import { useRealtimeEvents } from "./use-realtime-events";

function sortEntries(entries: SystemFileEntryDto[]): SystemFileEntryDto[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export interface DeleteSystemFileTarget {
  name: string;
  path: string;
  kind: "file" | "directory";
  isCore: boolean;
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
  const [activeEntry, setActiveEntry] = useState<SystemFileEntryDto | null>(null);
  const [documentState, setDocumentState] =
    useState<SystemFileContentResponse | null>(null);
  const [draft, setDraftState] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const mountedRef = useRef(true);
  const documentRef = useRef<SystemFileContentResponse | null>(null);
  const dirtyRef = useRef(false);

  const folderPath = folderHistory[folderHistory.length - 1] ?? ".";

  const applyContent = useCallback((content: SystemFileContentResponse) => {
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
    setDraftState(content.isBinary ? "" : content.content);
    setSavedContent(content.isBinary ? "" : content.content);
    setRevision((value) => value + 1);
  }, []);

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

  const openPath = useCallback(async (filePath: string): Promise<boolean> => {
    const normalized = normalizeSystemFilePath(filePath);
    if (!normalized) return false;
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
    try {
      const content = await api.systemFileContent(normalized);
      if (!mountedRef.current) return false;
      applyContent(content);
      return true;
    } catch (caught) {
      if (!mountedRef.current) return false;
      setActiveEntry(null);
      setError(errorMessage(caught));
      return false;
    }
  }, [applyContent]);

  const openEntry = useCallback(async (entry: SystemFileEntryDto) => {
    if (entry.kind === "directory") return;
    await openPath(entry.path);
  }, [openPath]);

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
    setError(null);
  }, []);

  const isEditing = Boolean(
    documentState && !documentState.isBinary && documentState.editable,
  );
  const dirty = isEditing && draft !== savedContent;
  const canDelete = Boolean(documentState && !documentState.isCore);

  useEffect(() => {
    documentRef.current = documentState;
  }, [documentState]);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!documentState || documentState.isBinary || !documentState.editable) {
      return false;
    }
    if (saving) return false;
    const targetPath = documentState.path;
    const contentToSave = draft;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveSystemFileContent(targetPath, contentToSave);
      if (!mountedRef.current || documentRef.current?.path !== targetPath) {
        return false;
      }
      setDocumentState(saved);
      setSavedContent(contentToSave);
      setSaving(false);
      return true;
    } catch (caught) {
      if (!mountedRef.current || documentRef.current?.path !== targetPath) {
        return false;
      }
      setError(errorMessage(caught));
      setSaving(false);
      return false;
    }
  }, [documentState, draft, saving]);

  const createFile = useCallback(
    async (fileName: string): Promise<boolean> => {
      const trimmed = fileName.trim();
      if (!trimmed) {
        setError(translateError("File name is required"));
        return false;
      }
      if (/[\\/]|\.\./.test(trimmed)) {
        setError(translateError("File names cannot contain path separators"));
        return false;
      }
      if (isSystemFileName(trimmed)) {
        setError(
          translateError(
            "Core System Files already exist and cannot be recreated",
          ),
        );
        return false;
      }
      const targetPath =
        folderPath === "." ? trimmed : `${folderPath}/${trimmed}`;
      if (entries.some((entry) => entry.path === targetPath)) {
        setError(translateError("A file with this name already exists"));
        return false;
      }
      setError(null);
      try {
        const saved = await api.saveSystemFileContent(targetPath, "");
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
    [applyContent, entries, folderPath, refresh],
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

  const removeEntry = useCallback(async (entry: DeleteSystemFileTarget): Promise<boolean> => {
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

  useRealtimeEvents(["system_file.updated"], (event) => {
    const path = typeof event.path === "string" ? event.path : null;
    if (!path) return;
    void refresh();
    const current = documentRef.current;
    if (!current || current.path !== path || dirtyRef.current) return;
    void api
      .systemFileContent(path)
      .then((content) => {
        if (!mountedRef.current) return;
        applyContent(content);
      })
      .catch(() => undefined);
  });

  useEffect(() => {
    if (!dirty || saving || error) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 1_500);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, error, save]);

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
      openPath,
      openFolder,
      browseUp,
      closeDocument,
      save,
      revert,
      download,
      createFile,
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
      openPath,
      openFolder,
      browseUp,
      closeDocument,
      save,
      revert,
      download,
      createFile,
      remove,
      removeEntry,
      refresh,
    ],
  );
  return memo;
}
