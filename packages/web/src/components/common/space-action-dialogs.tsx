import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useI18n } from "../../lib/i18n";
import { ConfirmDialog } from "../ui/confirm-dialog";
import {
  ChangeSpaceIconDialog,
  RenameSpaceDialog,
} from "./space-dialogs";

export interface SpaceActionDialogsProps {
  renameTarget: ArtifactDto | null;
  iconTarget: ArtifactDto | null;
  deleteTarget?: ArtifactDto | null;
  busy?: boolean;
  deleteTestId?: string;
  onCloseRename: () => void;
  onConfirmRename: (nextTitle: string) => void;
  onCloseChangeIcon: () => void;
  onConfirmChangeIcon: (nextIcon: SpaceIconId) => void;
  onCloseDelete?: () => void;
  onConfirmDelete?: () => void;
}

/**
 * Pure presentational dialog bundle for Space/Artifact rename, icon change,
 * and permanent deletion confirmation.
 */
export function SpaceActionDialogs({
  renameTarget,
  iconTarget,
  deleteTarget = null,
  busy = false,
  deleteTestId = "space-delete-dialog",
  onCloseRename,
  onConfirmRename,
  onCloseChangeIcon,
  onConfirmChangeIcon,
  onCloseDelete,
  onConfirmDelete,
}: SpaceActionDialogsProps) {
  const { t } = useI18n();

  return (
    <>
      <RenameSpaceDialog
        open={renameTarget !== null}
        initialTitle={renameTarget?.title ?? ""}
        heading={
          renameTarget && !isHtmlArtifact(renameTarget)
            ? t("Rename artifact")
            : t("Rename space")
        }
        busy={busy}
        onClose={onCloseRename}
        onConfirm={onConfirmRename}
      />

      <ChangeSpaceIconDialog
        open={iconTarget !== null}
        title={iconTarget?.title ?? ""}
        initialIcon={iconTarget?.icon}
        busy={busy}
        onClose={onCloseChangeIcon}
        onConfirm={onConfirmChangeIcon}
      />

      {onCloseDelete && onConfirmDelete ? (
        <ConfirmDialog
          open={deleteTarget !== null}
          title={t("Delete {title}?", { title: deleteTarget?.title ?? "" })}
          description={t(
            "This permanently deletes this Space. This action cannot be undone.",
          )}
          confirmLabel={t("Delete")}
          cancelLabel={t("Cancel")}
          busy={busy}
          testId={deleteTestId}
          onCancel={onCloseDelete}
          onConfirm={onConfirmDelete}
        />
      ) : null}
    </>
  );
}
