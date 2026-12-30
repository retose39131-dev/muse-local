import { useCallback, useEffect, useRef, useState } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";

export interface UseSpaceActionsOptions {
  onRename?: (
    artifactId: string,
    title: string,
  ) => Promise<ArtifactDto | null>;
  onChangeIcon?: (
    artifactId: string,
    icon: SpaceIconId,
  ) => Promise<ArtifactDto | null>;
  onDelete?: (artifactId: string) => Promise<boolean>;
}

export interface SpaceActionsController {
  renameTarget: ArtifactDto | null;
  iconTarget: ArtifactDto | null;
  deleteTarget: ArtifactDto | null;
  dialogBusy: boolean;
  openRename: (artifact: ArtifactDto) => void;
  openChangeIcon: (artifact: ArtifactDto) => void;
  openDelete: (artifact: ArtifactDto) => void;
  closeRename: () => void;
  closeChangeIcon: () => void;
  closeDelete: () => void;
  confirmRename: (nextTitle: string) => void;
  confirmChangeIcon: (nextIcon: SpaceIconId) => void;
  confirmDelete: () => void;
}

/**
 * Shared Space/Artifact rename, icon picker, and delete modal state controller
 * with StrictMode-safe mount tracking and synchronous re-entry locking.
 */
export function useSpaceActions({
  onRename,
  onChangeIcon,
  onDelete,
}: UseSpaceActionsOptions): SpaceActionsController {
  const [renameTarget, setRenameTarget] = useState<ArtifactDto | null>(null);
  const [iconTarget, setIconTarget] = useState<ArtifactDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ArtifactDto | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const openRename = useCallback((artifact: ArtifactDto) => {
    setRenameTarget(artifact);
  }, []);

  const openChangeIcon = useCallback((artifact: ArtifactDto) => {
    setIconTarget(artifact);
  }, []);

  const openDelete = useCallback((artifact: ArtifactDto) => {
    setDeleteTarget(artifact);
  }, []);

  const closeRename = useCallback(() => {
    if (!busyRef.current) setRenameTarget(null);
  }, []);

  const closeChangeIcon = useCallback(() => {
    if (!busyRef.current) setIconTarget(null);
  }, []);

  const closeDelete = useCallback(() => {
    if (!busyRef.current) setDeleteTarget(null);
  }, []);

  const runDialogAction = useCallback(
    <T,>(
      action: () => Promise<T>,
      onSuccess: (result: T) => void,
    ) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setDialogBusy(true);
      void Promise.resolve()
        .then(action)
        .then((result) => {
          if (mountedRef.current) onSuccess(result);
        })
        .catch(() => undefined)
        .finally(() => {
          busyRef.current = false;
          if (mountedRef.current) setDialogBusy(false);
        });
    },
    [],
  );

  const confirmRename = useCallback(
    (nextTitle: string) => {
      const target = renameTarget;
      if (!target || !onRename) return;
      runDialogAction(
        () => onRename(target.id, nextTitle),
        (updated) => {
          if (updated) setRenameTarget(null);
        },
      );
    },
    [onRename, renameTarget, runDialogAction],
  );

  const confirmChangeIcon = useCallback(
    (nextIcon: SpaceIconId) => {
      const target = iconTarget;
      if (!target || !onChangeIcon) return;
      runDialogAction(
        () => onChangeIcon(target.id, nextIcon),
        (updated) => {
          if (updated) setIconTarget(null);
        },
      );
    },
    [iconTarget, onChangeIcon, runDialogAction],
  );

  const confirmDelete = useCallback(() => {
    const target = deleteTarget;
    if (!target || !onDelete) return;
    runDialogAction(
      () => onDelete(target.id),
      (ok) => {
        if (ok) setDeleteTarget(null);
      },
    );
  }, [deleteTarget, onDelete, runDialogAction]);

  return {
    renameTarget,
    iconTarget,
    deleteTarget,
    dialogBusy,
    openRename,
    openChangeIcon,
    openDelete,
    closeRename,
    closeChangeIcon,
    closeDelete,
    confirmRename,
    confirmChangeIcon,
    confirmDelete,
  };
}
