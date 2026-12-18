import { useCallback, useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import type { PasskeyDto, PasskeyRegisterVerifyRequest } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage as genericErrorMessage } from "../lib/errors";
import { passkeyOriginIssue } from "../lib/passkey";
import { translateError, useI18n } from "../lib/i18n";

function passkeyErrorMessage(error: unknown): string {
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
  return genericErrorMessage(error);
}

export function usePasskeys() {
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
      setNotice({ kind: "error", text: passkeyErrorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRegister = useCallback(async () => {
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
        text: t(
          'Passkey "{name}" registered. You can now sign in without the passphrase.',
          { name: result.passkey.name },
        ),
      });
    } catch (error) {
      setNotice({ kind: "error", text: passkeyErrorMessage(error) });
    } finally {
      setRegistering(false);
    }
  }, [nameDraft, registering, supported, t]);

  const startRename = useCallback((passkey: PasskeyDto) => {
    setEditingId(passkey.id);
    setRenameDraft(passkey.name);
    setNotice(null);
  }, []);

  const commitRename = useCallback(
    async (passkey: PasskeyDto) => {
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
        setNotice({ kind: "error", text: passkeyErrorMessage(error) });
      } finally {
        setRenaming(false);
      }
    },
    [renameDraft, renaming, t],
  );

  const handleDelete = useCallback(
    async (passkey: PasskeyDto) => {
      if (deletingId) return;
      setDeletingId(passkey.id);
      setNotice(null);
      try {
        await api.deletePasskey(passkey.id);
        setPasskeys((current) =>
          current.filter((item) => item.id !== passkey.id),
        );
        setEditingId((current) => (current === passkey.id ? null : current));
        setNotice({
          kind: "ok",
          text: t(
            'Passkey "{name}" removed. Passphrase sign-in remains available.',
            { name: passkey.name },
          ),
        });
      } catch (error) {
        setNotice({ kind: "error", text: passkeyErrorMessage(error) });
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId, t],
  );

  return {
    passkeys,
    loading,
    nameDraft,
    setNameDraft,
    registering,
    deletingId,
    editingId,
    setEditingId,
    renameDraft,
    setRenameDraft,
    renaming,
    notice,
    originIssue,
    supported,
    handleRegister,
    startRename,
    commitRename,
    handleDelete,
  };
}
