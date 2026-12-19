import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  WebsiteCredentialCreateRequest,
  WebsiteCredentialDto,
  WebsiteCredentialUpdateRequest,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export interface WebsiteCredentialFormState {
  url: string;
  name: string;
  username: string;
  password: string;
}

export const EMPTY_WEBSITE_CREDENTIAL_FORM: WebsiteCredentialFormState = {
  url: "",
  name: "",
  username: "",
  password: "",
};

export function useWebsiteCredentials() {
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
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .websiteCredentials()
      .then((result) => {
        if (!cancelled) setCredentials(result.credentials);
      })
      .catch((error) => {
        if (!cancelled) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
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

  const startEdit = useCallback((credential: WebsiteCredentialDto) => {
    setEditingId(credential.id);
    setForm({
      url: credential.url,
      name: credential.name,
      username: credential.username,
      password: "",
    });
    setShowFormPassword(false);
    setNotice(null);
  }, []);

  const toggleShowFormPassword = useCallback(() => {
    setShowFormPassword((current) => !current);
  }, []);

  const submit = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (busy) return;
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
      if (!editingId && !password) {
        setNotice({
          kind: "error",
          text: t("Password is required."),
        });
        return;
      }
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
          setCredentials((current) =>
            current.map((item) =>
              item.id === editingId ? result.credential : item,
            ),
          );
          setRevealed((current) => {
            const next = { ...current };
            delete next[editingId];
            return next;
          });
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
          setCredentials((current) => [...current, result.credential]);
          setNotice({
            kind: "ok",
            text: t("Website credential saved."),
          });
        }
        resetForm();
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, editingId, form, resetForm, t],
  );

  const remove = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (busy) return;
      setBusy(true);
      setNotice(null);
      try {
        await api.deleteWebsiteCredential(credential.id);
        setCredentials((current) =>
          current.filter((item) => item.id !== credential.id),
        );
        setRevealed((current) => {
          const next = { ...current };
          delete next[credential.id];
          return next;
        });
        if (editingId === credential.id) resetForm();
        setNotice({
          kind: "ok",
          text: t("Website credential deleted."),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [busy, editingId, resetForm, t],
  );

  const toggleReveal = useCallback(
    async (credential: WebsiteCredentialDto) => {
      if (revealed[credential.id] !== undefined) {
        setRevealed((current) => {
          const next = { ...current };
          delete next[credential.id];
          return next;
        });
        return;
      }
      if (revealingId) return;
      setRevealingId(credential.id);
      setNotice(null);
      try {
        const result = await api.revealWebsiteCredential(credential.id);
        setRevealed((current) => ({
          ...current,
          [credential.id]: result.password,
        }));
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setRevealingId(null);
      }
    },
    [revealed, revealingId],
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
    revealed,
    notice,
    setNotice,
    startEdit,
    cancelEdit: resetForm,
    submit,
    remove,
    toggleReveal,
  };
}
