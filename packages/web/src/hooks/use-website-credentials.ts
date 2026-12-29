import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  WebsiteCredentialCreateRequest,
  WebsiteCredentialDto,
  WebsiteCredentialUpdateRequest,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export const DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS = 30_000;

export interface WebsiteCredentialFormState {
  url: string;
  name: string;
  username: string;
  password: string;
}

export interface UseWebsiteCredentialsOptions {
  revealTimeoutMs?: number;
}

export const EMPTY_WEBSITE_CREDENTIAL_FORM: WebsiteCredentialFormState = {
  url: "",
  name: "",
  username: "",
  password: "",
};

export function useWebsiteCredentials(
  options: UseWebsiteCredentialsOptions = {},
) {
  const revealTimeoutMs =
    options.revealTimeoutMs ?? DEFAULT_CREDENTIAL_REVEAL_TIMEOUT_MS;
  const { t } = useI18n();
  const [credentials, setCredentials] = useState<WebsiteCredentialDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<WebsiteCredentialFormState>(
    EMPTY_WEBSITE_CREDENTIAL_FORM,
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revealingId, setRevealingId] = useState<string | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const revealingRef = useRef<string | null>(null);
  const copyingRef = useRef<string | null>(null);
  const revealedRef = useRef<Record<string, string>>({});
  const revealEpochsRef = useRef<Map<string, number>>(new Map());
  const revealTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const bumpRevealEpoch = useCallback((id: string): number => {
    const next = (revealEpochsRef.current.get(id) ?? 0) + 1;
    revealEpochsRef.current.set(id, next);
    return next;
  }, []);

  const clearRevealTimer = useCallback((id: string) => {
    const timer = revealTimersRef.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      revealTimersRef.current.delete(id);
    }
  }, []);

  const hideRevealed = useCallback(
    (id: string) => {
      bumpRevealEpoch(id);
      clearRevealTimer(id);
      if (revealedRef.current[id] !== undefined) {
        const next = { ...revealedRef.current };
        delete next[id];
        revealedRef.current = next;
      }
      if (mountedRef.current) {
        setRevealed((current) => {
          if (current[id] === undefined) return current;
          const next = { ...current };
          delete next[id];
          return next;
        });
      }
    },
    [bumpRevealEpoch, clearRevealTimer],
  );

  const scheduleRevealExpiry = useCallback(
    (id: string) => {
      clearRevealTimer(id);
      if (revealTimeoutMs <= 0) return;
      const timer = setTimeout(() => {
        revealTimersRef.current.delete(id);
        hideRevealed(id);
      }, revealTimeoutMs);
      revealTimersRef.current.set(id, timer);
    },
    [clearRevealTimer, hideRevealed, revealTimeoutMs],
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
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      })
      .finally(() => {
        if (mountedRef.current && requestId === loadSeqRef.current) {
          setLoading(false);
        }
      });
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const setField = useCallback(
    (field: keyof WebsiteCredentialFormState, value: string) => {
      setForm((current) => ({ ...current, [field]: value }));
    },
    [],
  );

  const resetForm = useCallback(() => {
    setForm(EMPTY_WEBSITE_CREDENTIAL_FORM);
    setEditingId(null);
    setShowFormPassword(false);
  }, []);

  const startEdit = useCallback(
    (credential: WebsiteCredentialDto) => {
      if (busyRef.current) return;
      hideRevealed(credential.id);
      setEditingId(credential.id);
      setForm({
        url: credential.url,
        name: credential.name,
        username: credential.username,
        password: "",
      });
      setShowFormPassword(false);
      setNotice(null);
    },
    [hideRevealed],
  );

  const toggleShowFormPassword = useCallback(() => {
    setShowFormPassword((current) => !current);
  }, []);

  const submit = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busyRef.current) return;
      const url = form.url.trim();
      const name = form.name.trim();
      const username = form.username.trim();
      const password = form.password;
      if (!url || !name || !username) {
        setNotice({
          kind: "error",
          text: t("Website URL, name and username are required."),
        });
        return;
      }
      if (!editingId && !password.trim()) {
        setNotice({
          kind: "error",
          text: t("Password is required."),
        });
        return;
      }
      if (editingId && password.length > 0 && !password.trim()) {
        setNotice({
          kind: "error",
          text: t("Password is required."),
        });
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        if (editingId) {
          const update: WebsiteCredentialUpdateRequest = {
            url,
            name,
            username,
            ...(password ? { password } : {}),
          };
          const result = await api.updateWebsiteCredential(editingId, update);
          if (!mountedRef.current) return;
          loadSeqRef.current += 1;
          setLoading(false);
          setCredentials((current) =>
            current.map((item) =>
              item.id === editingId ? result.credential : item,
            ),
          );
          hideRevealed(editingId);
          setNotice({
            kind: "ok",
            text: t("Website credential updated."),
          });
        } else {
          const create: WebsiteCredentialCreateRequest = {
            url,
            name,
            username,
            password,
          };
          const result = await api.createWebsiteCredential(create);
          if (!mountedRef.current) return;
          loadSeqRef.current += 1;
          setLoading(false);
          setCredentials((current) => [...current, result.credential]);
          setNotice({
            kind: "ok",
            text: t("Website credential saved."),
          });
        }
        resetForm();
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [editingId, form, hideRevealed, resetForm, t],
  );

  const remove = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (busyRef.current) return;
      hideRevealed(credential.id);
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        await api.deleteWebsiteCredential(credential.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        hideRevealed(credential.id);
        setCredentials((current) =>
          current.filter((item) => item.id !== credential.id),
        );
        if (editingId === credential.id) resetForm();
        setNotice({
          kind: "ok",
          text: t("Website credential deleted."),
        });
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [editingId, hideRevealed, resetForm, t],
  );

  const toggleReveal = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (revealedRef.current[credential.id] !== undefined) {
        hideRevealed(credential.id);
        return;
      }
      if (revealingRef.current) return;
      const epoch = bumpRevealEpoch(credential.id);
      revealingRef.current = credential.id;
      setRevealingId(credential.id);
      setNotice(null);
      try {
        const result = await api.revealWebsiteCredential(credential.id);
        if (
          !mountedRef.current ||
          revealEpochsRef.current.get(credential.id) !== epoch
        ) {
          return;
        }
        revealedRef.current = {
          ...revealedRef.current,
          [credential.id]: result.password,
        };
        setRevealed((current) => ({
          ...current,
          [credential.id]: result.password,
        }));
        scheduleRevealExpiry(credential.id);
      } catch (error) {
        if (
          mountedRef.current &&
          revealEpochsRef.current.get(credential.id) === epoch
        ) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        revealingRef.current = null;
        if (mountedRef.current) setRevealingId(null);
      }
    },
    [bumpRevealEpoch, hideRevealed, scheduleRevealExpiry],
  );

  const copyPassword = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (copyingRef.current) return;
      if (!navigator.clipboard?.writeText) {
        setNotice({
          kind: "error",
          text: t("Clipboard copy is unavailable in this browser."),
        });
        return;
      }
      copyingRef.current = credential.id;
      setCopyingId(credential.id);
      setNotice(null);
      try {
        const cached = revealedRef.current[credential.id];
        const password =
          cached !== undefined
            ? cached
            : (await api.revealWebsiteCredential(credential.id)).password;
        if (!mountedRef.current) return;
        await navigator.clipboard.writeText(password);
        if (mountedRef.current) {
          setNotice({
            kind: "ok",
            text: t("Password copied to clipboard."),
          });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        copyingRef.current = null;
        if (mountedRef.current) setCopyingId(null);
      }
    },
    [t],
  );

  return {
    credentials,
    loading,
    form,
    setField,
    editingId,
    showFormPassword,
    toggleShowFormPassword,
    busy,
    revealingId,
    copyingId,
    revealed,
    notice,
    setNotice,
    startEdit,
    cancelEdit: resetForm,
    submit,
    remove,
    toggleReveal,
    copyPassword,
  };
}
