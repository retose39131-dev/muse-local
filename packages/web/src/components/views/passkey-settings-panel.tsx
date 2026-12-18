import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Fingerprint,
  KeyRound,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import type { PasskeyDto, PasskeyRegisterVerifyRequest } from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { passkeyOriginIssue } from "../../lib/passkey";
import {  translateError, useI18n, localeCode  } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof DOMException) {
    if (error.name === "SecurityError") {
      return translateError(
        "Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins.",
      );
    }
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      return translateError("Passkey creation was cancelled or timed out.");
    }
    if (error.name === "InvalidStateError") {
      return translateError(
        "This authenticator already has a Passkey registered for Muse Local.",
      );
    }
  }
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function formatTimestamp(value: string | null): string {
  if (!value) return translateError("Never used");
  try {
    return new Intl.DateTimeFormat(localeCode(), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function transportLabel(transport: string): string {
  switch (transport) {
    case "internal":
      return translateError("This device");
    case "hybrid":
      return translateError("Phone / tablet");
    case "usb":
      return translateError("USB key");
    case "nfc":
      return translateError("NFC key");
    case "ble":
      return translateError("Bluetooth key");
    default:
      return transport;
  }
}

export function PasskeySettingsPanel() {
  const { t } = useI18n();
  const [passkeys, setPasskeys] = useState<PasskeyDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [nameDraft, setNameDraft] = useState("");
  const [registering, setRegistering] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const originIssue = passkeyOriginIssue();
  const supported =
    typeof window !== "undefined" &&
    browserSupportsWebAuthn() &&
    originIssue === null;

  const load = useCallback(async () => {
    try {
      const response = await api.passkeys();
      setPasskeys(response.passkeys);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRegister = async () => {
    if (registering) return;
    setRegistering(true);
    setNotice(null);
    try {
      if (!supported) {
        throw new Error(
          "Passkeys require HTTPS (or localhost) and a WebAuthn-capable browser.",
        );
      }
      const started = await api.passkeyRegisterOptions();
      const response = await startRegistration({
        optionsJSON:
          started.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
      const result = await api.registerPasskey({
        flowId: started.flowId,
        ...(nameDraft.trim() ? { name: nameDraft.trim() } : {}),
        response: response as unknown as PasskeyRegisterVerifyRequest["response"],
      });
      setPasskeys((current) => [...current, result.passkey]);
      setNameDraft("");
      setNotice({
        kind: "ok",
        text: t("Passkey \"{name}\" registered. You can now sign in without the passphrase.", {
          name: result.passkey.name,
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setRegistering(false);
    }
  };

  const startRename = (passkey: PasskeyDto) => {
    setEditingId(passkey.id);
    setRenameDraft(passkey.name);
    setNotice(null);
  };

  const commitRename = async (passkey: PasskeyDto) => {
    const trimmed = renameDraft.trim();
    if (!trimmed || renaming) return;
    if (trimmed === passkey.name) {
      setEditingId(null);
      return;
    }
    setRenaming(true);
    setNotice(null);
    try {
      const result = await api.renamePasskey(passkey.id, trimmed);
      setPasskeys((current) =>
        current.map((item) =>
          item.id === result.passkey.id ? result.passkey : item,
        ),
      );
      setEditingId(null);
      setNotice({ kind: "ok", text: t("Passkey renamed.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async (passkey: PasskeyDto) => {
    if (deletingId) return;
    setDeletingId(passkey.id);
    setNotice(null);
    try {
      await api.deletePasskey(passkey.id);
      setPasskeys((current) => current.filter((item) => item.id !== passkey.id));
      if (editingId === passkey.id) setEditingId(null);
      setNotice({
        kind: "ok",
        text: t("Passkey \"{name}\" removed. Passphrase sign-in remains available.", {
          name: passkey.name,
        }),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      aria-labelledby="passkey-settings-heading"
      data-testid="passkey-settings-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Fingerprint className="h-4 w-4 text-zinc-400" />
        <h2
          id="passkey-settings-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
        >
          {t("Security & access")}
        </h2>
      </div>

      <div className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:bg-violet-400/10 dark:text-violet-300">
            <KeyRound className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
              {t("Passkeys (WebAuthn)")}
            </h3>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
              {t("Register a platform or hardware Passkey for passwordless sign-in. Private keys stay inside your authenticator and never reach the Control Plane. Your Owner passphrase always remains available as a fallback.")}
            </p>
          </div>
          <span
            data-testid="passkey-count"
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/70 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            {t("{count} registered", { count: passkeys.length })}
          </span>
        </div>

        {!supported ? (
          <p
            data-testid="passkey-https-note"
            className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2 text-[11.5px] leading-5 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
          >
            {originIssue ??
              t("This browser does not expose WebAuthn. Use a modern browser over HTTPS or localhost.")}
          </p>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="passkey-name" className="sr-only">
            {t("Passkey name")}
          </label>
          <Input
            id="passkey-name"
            data-testid="passkey-name-input"
            value={nameDraft}
            disabled={registering}
            maxLength={60}
            onChange={(event) => setNameDraft(event.target.value)}
            placeholder={t("Passkey name (e.g. MacBook Touch ID)")}
            className="h-10 rounded-xl sm:max-w-xs"
          />
          <Button
            type="button"
            size="sm"
            data-testid="passkey-register-submit"
            disabled={registering || !supported}
            onClick={() => void handleRegister()}
            className="h-10 rounded-xl px-3.5"
          >
            {registering ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Fingerprint className="h-3.5 w-3.5" />
            )}
            {t(registering ? "Waiting for authenticator…" : "Register Passkey")}
          </Button>
        </div>

        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="passkey-notice"
            className={cn(
              "mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{t(notice.text)}</span>
          </p>
        ) : null}

        <div className="mt-4 space-y-2">
          {loading ? (
            <p className="text-[12px] text-zinc-400 dark:text-zinc-500">
              {t("Loading Passkeys…")}
            </p>
          ) : passkeys.length === 0 ? (
            <p
              data-testid="passkey-empty"
              className="rounded-xl border border-dashed border-zinc-200 px-3.5 py-4 text-center text-[12px] text-zinc-400 dark:border-white/10 dark:text-zinc-500"
            >
              {t("No Passkeys registered yet. Add one above to unlock Muse with your device biometrics.")}
            </p>
          ) : (
            passkeys.map((passkey) => {
              const editing = editingId === passkey.id;
              const deleting = deletingId === passkey.id;
              return (
                <div
                  key={passkey.id}
                  data-testid="passkey-card"
                  data-passkey-id={passkey.id}
                  className="flex flex-wrap items-center gap-2.5 rounded-xl border border-zinc-200/80 bg-white/70 px-3.5 py-2.5 dark:border-white/[0.07] dark:bg-white/[0.025]"
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300">
                    <Fingerprint className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {editing ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          data-testid="passkey-rename-input"
                          aria-label={t("Passkey name")}
                          value={renameDraft}
                          maxLength={60}
                          autoFocus
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void commitRename(passkey);
                            }
                            if (event.key === "Escape") setEditingId(null);
                          }}
                          className="h-8 rounded-lg text-[13px]"
                        />
                        <Button
                          type="button"
                          size="icon"
                          data-testid="passkey-rename-save"
                          aria-label={t("Save Passkey name")}
                          disabled={renaming || !renameDraft.trim()}
                          onClick={() => void commitRename(passkey)}
                          className="h-8 w-8 rounded-lg"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          data-testid="passkey-rename-cancel"
                          aria-label={t("Cancel Passkey rename")}
                          onClick={() => setEditingId(null)}
                          className="h-8 w-8 rounded-lg"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <p
                          data-testid="passkey-name"
                          className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100"
                        >
                          {passkey.name}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                          <span>
                            {t(passkey.deviceType === "multiDevice"
                              ? "Synced passkey"
                              : "Device-bound passkey")}
                          </span>
                          <span>·</span>
                          <span>
                            {passkey.transports.length > 0
                              ? passkey.transports
                                  .map(transportLabel)
                                  .join(", ")
                              : t("Authenticator")}
                          </span>
                          <span>·</span>
                          <span>
                            {t("Added")} {formatTimestamp(passkey.createdAt)}
                          </span>
                          <span>·</span>
                          <span>
                            {t("Last used")} {formatTimestamp(passkey.lastUsedAt)}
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
                        size="icon"
                        data-testid="passkey-rename"
                        aria-label={`${t("Rename")} ${passkey.name}`}
                        title={t("Rename Passkey")}
                        disabled={deleting}
                        onClick={() => startRename(passkey)}
                        className="h-8 w-8 rounded-lg"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        data-testid="passkey-delete"
                        aria-label={`${t("Remove")} ${passkey.name}`}
                        title={t("Remove Passkey")}
                        disabled={deleting}
                        onClick={() => void handleDelete(passkey)}
                        className="h-8 w-8 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400"
                      >
                        {deleting ? (
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
