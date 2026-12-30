import { Check, Fingerprint, Pencil, Trash2, X } from "lucide-react";
import type { PasskeyDto } from "@muse/shared";
import {
  localeCode,
  tr,
  useI18n,
  type Translate,
} from "../../lib/i18n";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export function formatPasskeyTimestamp(
  value: string | null,
  t: Translate = tr,
): string {
  if (!value) return t("Never used");
  try {
    return new Intl.DateTimeFormat(localeCode(), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function passkeyTransportLabel(
  transport: string,
  t: Translate = tr,
): string {
  switch (transport) {
    case "internal":
      return t("This device");
    case "hybrid":
      return t("Phone / tablet");
    case "usb":
      return t("USB key");
    case "nfc":
      return t("NFC key");
    case "ble":
      return t("Bluetooth key");
    default:
      return transport;
  }
}

export interface PasskeyRowProps {
  passkey: PasskeyDto;
  editing: boolean;
  deleting: boolean;
  renaming: boolean;
  renameDraft: string;
  onRenameDraftChange: (value: string) => void;
  onStartRename: (passkey: PasskeyDto) => void;
  onCommitRename: (passkey: PasskeyDto) => void | Promise<void>;
  onCancelRename: () => void;
  onDelete: (passkey: PasskeyDto) => void | Promise<void>;
}

/** Pure presentational row for a registered Passkey credential. */
export function PasskeyRow({
  passkey,
  editing,
  deleting,
  renaming,
  renameDraft,
  onRenameDraftChange,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDelete,
}: PasskeyRowProps) {
  const { t } = useI18n();

  return (
    <div
      data-testid="passkey-card"
      data-passkey-id={passkey.id}
      className="flex flex-wrap items-center gap-3 rounded-12 px-3 py-2.5"
    >
      <Fingerprint
        className="size-4 shrink-0 text-text-secondary"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="flex items-center gap-1.5">
            <Input
              data-testid="passkey-rename-input"
              aria-label={t("Passkey name")}
              inputSize="sm"
              value={renameDraft}
              maxLength={60}
              autoFocus
              onChange={(event) => onRenameDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void onCommitRename(passkey);
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onCancelRename();
                }
              }}
              className="bg-fill-primary"
            />
            <Button
              type="button"
              size="icon-sm"
              data-testid="passkey-rename-save"
              aria-label={t("Save Passkey name")}
              aria-busy={renaming}
              disabled={renaming || !renameDraft.trim()}
              onClick={() => void onCommitRename(passkey)}
            >
              {renaming ? <Spinner data-icon="inline-start" /> : <Check />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="passkey-rename-cancel"
              aria-label={t("Cancel Passkey rename")}
              onClick={onCancelRename}
            >
              <X />
            </Button>
          </div>
        ) : (
          <>
            <p
              data-testid="passkey-name"
              className="truncate text-subheadline-large-medium text-text-primary"
            >
              {passkey.name}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption-1 text-text-secondary">
              <span>
                {t(
                  passkey.deviceType === "multiDevice"
                    ? "Synced passkey"
                    : "Device-bound passkey",
                )}
              </span>
              <span>·</span>
              <span>
                {passkey.transports.length > 0
                  ? passkey.transports
                      .map((transport) => passkeyTransportLabel(transport, t))
                      .join(", ")
                  : t("Authenticator")}
              </span>
              <span>·</span>
              <span>
                {t("Added")} {formatPasskeyTimestamp(passkey.createdAt, t)}
              </span>
              <span>·</span>
              <span>
                {t("Last used")} {formatPasskeyTimestamp(passkey.lastUsedAt, t)}
              </span>
            </p>
          </>
        )}
      </div>
      {!editing ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="passkey-rename"
            aria-label={`${t("Rename")} ${passkey.name}`}
            title={t("Rename Passkey")}
            disabled={deleting}
            onClick={() => onStartRename(passkey)}
          >
            <Pencil />
          </Button>
          <Button
            type="button"
            variant="ghost-destructive"
            size="icon-sm"
            data-testid="passkey-delete"
            aria-label={`${t("Remove")} ${passkey.name}`}
            title={t("Remove Passkey")}
            aria-busy={deleting}
            disabled={deleting}
            onClick={() => void onDelete(passkey)}
          >
            {deleting ? <Spinner data-icon="inline-start" /> : <Trash2 />}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
