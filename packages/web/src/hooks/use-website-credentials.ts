import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { WebsiteCredentialDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  EMPTY_WEBSITE_CREDENTIAL_FORM,
  INITIAL_CREDENTIAL_EDITOR_STATE,
  applyCredentialSaved,
  buildWebsiteCredentialDraft,
  copyCredentialPassword,
  omitRevealedCredential,
  openEditorForCredential,
  scheduleRevealTimer,
  type WebsiteCredentialEditorState,
  type WebsiteCredentialFormState,
  type WebsiteCredentialNotice,
} from "../lib/website-credential-draft";

export { EMPTY_WEBSITE_CREDENTIAL_FORM, type WebsiteCredentialFormState };
export const DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS = 30_000;
export interface UseWebsiteCredentialsOptions {
  revealTimeoutMs?: number;
}

export function useWebsiteCredentials(options: UseWebsiteCredentialsOptions = {}) {
  const revealTimeoutMs = options.revealTimeoutMs ?? DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS;
  const { t } = useI18n();
  const [credentials, setCredentials] = useState<WebsiteCredentialDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<WebsiteCredentialEditorState>(
    INITIAL_CREDENTIAL_EDITOR_STATE,
  );
  const [busy, setBusy] = useState(false);
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<WebsiteCredentialNotice | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const revealingRef = useRef<string | null>(null);
  const copyingRef = useRef<string | null>(null);
  const revealedRef = useRef<Record<string, string>>({});
  const revealEpochsRef = useRef<Map<string, number>>(new Map());
  const revealTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const hideRevealed = useCallback((id: string) => {
    revealEpochsRef.current.set(id, (revealEpochsRef.current.get(id) ?? 0) + 1);
    const timer = revealTimersRef.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      revealTimersRef.current.delete(id);
    }
    revealedRef.current = omitRevealedCredential(revealedRef.current, id);
    if (mountedRef.current) {
      setRevealed((current) => omitRevealedCredential(current, id));
    }
  }, []);

  const scheduleRevealExpiry = useCallback(
    (id: string) => {
      scheduleRevealTimer(revealTimersRef.current, id, revealTimeoutMs, () => hideRevealed(id));
    },
    [hideRevealed, revealTimeoutMs],
  );

  useEffect(() => {
    mountedRef.current = true;
    const requestId = ++loadSeqRef.current;
    const timers = revealTimersRef.current;
    api
      .websiteCredentials()
      .then((result) => {
        if (mountedRef.current && requestId === loadSeqRef.current) {
          setCredentials(result.credentials);
        }
      })
      .catch((error) => {
        if (mountedRef.current && requestId === loadSeqRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      })
      .finally(() => {
        if (mountedRef.current && requestId === loadSeqRef.current) setLoading(false);
      });
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const setField = useCallback((field: keyof WebsiteCredentialFormState, value: string) => {
    setEditor((current) => ({
      ...current,
      form: { ...current.form, [field]: value },
    }));
  }, []);
  const resetForm = useCallback(() => setEditor(INITIAL_CREDENTIAL_EDITOR_STATE), []);
  const toggleShowFormPassword = useCallback(() => {
    setEditor((current) => ({ ...current, showFormPassword: !current.showFormPassword }));
  }, []);

  const runBusyAction = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      return true;
    } catch (error) {
      if (mountedRef.current) setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      return false;
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, []);

  const startEdit = useCallback(
    (credential: WebsiteCredentialDto) => {
      if (busyRef.current) return;
      hideRevealed(credential.id);
      setEditor(openEditorForCredential(credential));
      setNotice(null);
    },
    [hideRevealed],
  );

  const submit = useCallback(
    async (event?: FormEvent<HTMLFormElement>): Promise<boolean> => {
      event?.preventDefault();
      if (busyRef.current) return false;
      const draft = buildWebsiteCredentialDraft(editor.form, editor.editingId);
      if (!draft.ok) {
        setNotice({
          kind: "error",
          text:
            draft.reason === "missing_fields"
              ? t("Website URL, name and username are required.")
              : t("Password is required."),
        });
        return false;
      }
      return runBusyAction(async () => {
        const result =
          draft.mode === "update"
            ? await api.updateWebsiteCredential(draft.id, draft.payload)
            : await api.createWebsiteCredential(draft.payload);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        setCredentials((current) => applyCredentialSaved(current, result.credential, draft.mode));
        if (draft.mode === "update") hideRevealed(draft.id);
        setNotice({
          kind: "ok",
          text:
            draft.mode === "update"
              ? t("Website credential updated.")
              : t("Website credential saved."),
        });
        resetForm();
      });
    },
    [editor.editingId, editor.form, hideRevealed, resetForm, runBusyAction, t],
  );

  const remove = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (busyRef.current) return;
      hideRevealed(credential.id);
      await runBusyAction(async () => {
        await api.deleteWebsiteCredential(credential.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        hideRevealed(credential.id);
        setCredentials((current) =>
          current.filter((item) => item.id !== credential.id),
        );
        if (editor.editingId === credential.id) resetForm();
        setNotice({ kind: "ok", text: t("Website credential deleted.") });
      });
    },
    [editor.editingId, hideRevealed, resetForm, runBusyAction, t],
  );

  const toggleReveal = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (revealedRef.current[credential.id] !== undefined) {
        hideRevealed(credential.id);
        return;
      }
      if (revealingRef.current) return;
      const epoch = (revealEpochsRef.current.get(credential.id) ?? 0) + 1;
      revealEpochsRef.current.set(credential.id, epoch);
      revealingRef.current = credential.id;
      setRevealingId(credential.id);
      setNotice(null);
      try {
        const result = await api.revealWebsiteCredential(credential.id);
        if (!mountedRef.current || revealEpochsRef.current.get(credential.id) !== epoch) return;
        revealedRef.current = { ...revealedRef.current, [credential.id]: result.password };
        setRevealed((current) => ({ ...current, [credential.id]: result.password }));
        scheduleRevealExpiry(credential.id);
      } catch (error) {
        if (mountedRef.current && revealEpochsRef.current.get(credential.id) === epoch) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        revealingRef.current = null;
        if (mountedRef.current) setRevealingId(null);
      }
    },
    [hideRevealed, scheduleRevealExpiry],
  );

  const copyPassword = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (copyingRef.current) return;
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setNotice({ kind: "error", text: t("Clipboard copy is unavailable in this browser.") });
        return;
      }
      copyingRef.current = credential.id;
      setCopyingId(credential.id);
      setNotice(null);
      try {
        const copied = await copyCredentialPassword({
          cachedPassword: revealedRef.current[credential.id],
          reveal: async () => (await api.revealWebsiteCredential(credential.id)).password,
          writeText: (password) => navigator.clipboard.writeText(password),
          isMounted: () => mountedRef.current,
        });
        if (copied && mountedRef.current) {
          setNotice({ kind: "ok", text: t("Password copied to clipboard.") });
        }
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        copyingRef.current = null;
        if (mountedRef.current) setCopyingId(null);
      }
    },
    [t],
  );

  return {
    credentials, loading, form: editor.form, setField,
    editingId: editor.editingId, showFormPassword: editor.showFormPassword,
    toggleShowFormPassword, busy, revealingId, copyingId,
    revealed, notice, setNotice,
    startEdit, cancelEdit: resetForm, submit, remove, toggleReveal, copyPassword,
  };
}
