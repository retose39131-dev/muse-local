import { useCallback, useEffect, useRef, useState } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import type { PasskeyDto, PasskeyRegisterVerifyRequest } from "@muse/shared";
import { api } from "../lib/api";
import { passkeyOriginIssue } from "../lib/passkey";
import { useI18n, type Translate } from "../lib/i18n";

function webAuthnErrorName(error: unknown): string | null {
  if (error instanceof DOMException || error instanceof Error) {
    if (error.name && error.name !== "Error" && error.name !== "WebAuthnError") {
      return error.name;
    }
    const cause = (error as { cause?: unknown }).cause;
    if (
      (cause instanceof DOMException || cause instanceof Error) &&
      cause.name
    ) {
      return cause.name;
    }
    return error.name || null;
  }
  return null;
}

function passkeyErrorMessage(error: unknown, t: Translate): string {
  const name = webAuthnErrorName(error);
  if (name === "SecurityError") {
    return t(
      "Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins.",
    );
  }
  if (name === "NotAllowedError" || name === "AbortError") {
    return t("Passkey creation was cancelled or timed out.");
  }
  if (name === "InvalidStateError") {
    return t(
      "This authenticator already has a Passkey registered for Muse Local.",
    );
  }
  if (
    (error instanceof DOMException || error instanceof Error) &&
    error.message.trim().length > 0
  ) {
    return t(error.message);
  }
  return t("Something went wrong");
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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const mutatedSeqRef = useRef(0);
  const createdPasskeysRef = useRef<PasskeyDto[]>([]);
  const renamedPasskeysRef = useRef<Map<string, PasskeyDto>>(new Map());
  const deletedPasskeyIdsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const originIssue = passkeyOriginIssue();
  const supported =
    typeof window !== "undefined" &&
    browserSupportsWebAuthn() &&
    originIssue === null;

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const response = await api.passkeys();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      if (mutatedSeqRef.current === 0) {
        setPasskeys(response.passkeys);
      } else {
        const deleted = deletedPasskeyIdsRef.current;
        const renamed = renamedPasskeysRef.current;
        const merged = response.passkeys
          .filter((item) => !deleted.has(item.id))
          .map((item) => renamed.get(item.id) ?? item);
        const seen = new Set(merged.map((item) => item.id));
        const extra = createdPasskeysRef.current
          .filter((item) => !deleted.has(item.id) && !seen.has(item.id))
          .map((item) => renamed.get(item.id) ?? item);
        setPasskeys([...merged, ...extra]);
      }
    } catch (error) {
      if (
        !mountedRef.current ||
        requestId !== loadSeqRef.current ||
        mutatedSeqRef.current > 0
      ) {
        return;
      }
      setNotice({ kind: "error", text: passkeyErrorMessage(error, t) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  const handleRegister = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRegistering(true);
    setNotice(null);
    try {
      if (!supported) {
        setNotice({
          kind: "error",
          text: t(
            "Passkeys require HTTPS (or localhost) and a WebAuthn-capable browser.",
          ),
        });
        return;
      }
      const started = await api.passkeyRegisterOptions();
      if (!mountedRef.current) return;
      const response = await startRegistration({
        optionsJSON:
          started.options as unknown as PublicKeyCredentialCreationOptionsJSON,
      });
      if (!mountedRef.current) return;
      const result = await api.registerPasskey({
        flowId: started.flowId,
        ...(nameDraft.trim() ? { name: nameDraft.trim() } : {}),
        response: response as unknown as PasskeyRegisterVerifyRequest["response"],
      });
      if (!mountedRef.current) return;
      mutatedSeqRef.current += 1;
      createdPasskeysRef.current = [...createdPasskeysRef.current, result.passkey];
      setLoading(false);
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
      if (!mountedRef.current) return;
      setNotice({ kind: "error", text: passkeyErrorMessage(error, t) });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setRegistering(false);
    }
  }, [nameDraft, supported, t]);

  const startRename = useCallback((passkey: PasskeyDto) => {
    setEditingId(passkey.id);
    setRenameDraft(passkey.name);
    setNotice(null);
  }, []);

  const commitRename = useCallback(
    async (passkey: PasskeyDto) => {
      const trimmed = renameDraft.trim();
      if (!trimmed || busyRef.current) return;
      if (trimmed === passkey.name) {
        setEditingId(null);
        return;
      }
      busyRef.current = true;
      setRenaming(true);
      setNotice(null);
      try {
        const result = await api.renamePasskey(passkey.id, trimmed);
        if (!mountedRef.current) return;
        mutatedSeqRef.current += 1;
        renamedPasskeysRef.current.set(result.passkey.id, result.passkey);
        setLoading(false);
        setPasskeys((current) =>
          current.map((item) =>
            item.id === result.passkey.id ? result.passkey : item,
          ),
        );
        setEditingId(null);
        setNotice({ kind: "ok", text: t("Passkey renamed.") });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: passkeyErrorMessage(error, t) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setRenaming(false);
      }
    },
    [renameDraft, t],
  );

  const handleDelete = useCallback(
    async (passkey: PasskeyDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setDeletingId(passkey.id);
      setNotice(null);
      try {
        await api.deletePasskey(passkey.id);
        if (!mountedRef.current) return;
        mutatedSeqRef.current += 1;
        deletedPasskeyIdsRef.current.add(passkey.id);
        createdPasskeysRef.current = createdPasskeysRef.current.filter(
          (item) => item.id !== passkey.id,
        );
        renamedPasskeysRef.current.delete(passkey.id);
        setLoading(false);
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
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: passkeyErrorMessage(error, t) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setDeletingId(null);
      }
    },
    [t],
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
