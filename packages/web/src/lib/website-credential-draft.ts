import type {
  WebsiteCredentialCreateRequest,
  WebsiteCredentialDto,
  WebsiteCredentialUpdateRequest,
} from "@muse/shared";

export interface WebsiteCredentialFormState {
  url: string;
  name: string;
  username: string;
  password: string;
}

export interface WebsiteCredentialNotice {
  kind: "ok" | "error";
  text: string;
}

export const EMPTY_WEBSITE_CREDENTIAL_FORM: WebsiteCredentialFormState = {
  url: "",
  name: "",
  username: "",
  password: "",
};

export interface WebsiteCredentialEditorState {
  form: WebsiteCredentialFormState;
  editingId: string | null;
  showFormPassword: boolean;
}

export const INITIAL_CREDENTIAL_EDITOR_STATE: WebsiteCredentialEditorState = {
  form: EMPTY_WEBSITE_CREDENTIAL_FORM,
  editingId: null,
  showFormPassword: false,
};

export type WebsiteCredentialValidationReason =
  | "missing_fields"
  | "missing_password";

export type WebsiteCredentialDraft =
  | { ok: false; reason: WebsiteCredentialValidationReason }
  | { ok: true; mode: "create"; payload: WebsiteCredentialCreateRequest }
  | {
      ok: true;
      mode: "update";
      id: string;
      payload: WebsiteCredentialUpdateRequest;
    };

export function createEditCredentialForm(
  credential: WebsiteCredentialDto,
): WebsiteCredentialFormState {
  return {
    url: credential.url,
    name: credential.name,
    username: credential.username,
    password: "",
  };
}

export function openEditorForCredential(
  credential: WebsiteCredentialDto,
): WebsiteCredentialEditorState {
  return {
    form: createEditCredentialForm(credential),
    editingId: credential.id,
    showFormPassword: false,
  };
}

/**
 * Trims non-secret credential fields, validates required values without
 * altering intentional password whitespace, and omits blank passwords on edit
 * so the Control Plane keeps the stored ciphertext intact.
 */
export function buildWebsiteCredentialDraft(
  form: WebsiteCredentialFormState,
  editingId: string | null,
): WebsiteCredentialDraft {
  const url = form.url.trim();
  const name = form.name.trim();
  const username = form.username.trim();
  const password = form.password;
  if (!url || !name || !username) {
    return { ok: false, reason: "missing_fields" };
  }
  if (!editingId) {
    if (!password.trim()) {
      return { ok: false, reason: "missing_password" };
    }
    return { ok: true, mode: "create", payload: { url, name, username, password } };
  }
  if (password.length > 0 && !password.trim()) {
    return { ok: false, reason: "missing_password" };
  }
  return {
    ok: true,
    mode: "update",
    id: editingId,
    payload: { url, name, username, ...(password ? { password } : {}) },
  };
}

export function applyCredentialSaved(
  current: readonly WebsiteCredentialDto[],
  saved: WebsiteCredentialDto,
  mode: "create" | "update",
): WebsiteCredentialDto[] {
  return mode === "update"
    ? current.map((item) => (item.id === saved.id ? saved : item))
    : [...current, saved];
}

export function scheduleRevealTimer(
  timers: Map<string, ReturnType<typeof setTimeout>>,
  id: string,
  timeoutMs: number,
  onExpire: () => void,
): void {
  const existing = timers.get(id);
  if (existing !== undefined) {
    clearTimeout(existing);
    timers.delete(id);
  }
  if (timeoutMs <= 0) return;
  const timer = setTimeout(() => {
    timers.delete(id);
    onExpire();
  }, timeoutMs);
  timers.set(id, timer);
}

export function omitRevealedCredential(
  current: Record<string, string>,
  id: string,
): Record<string, string> {
  if (current[id] === undefined) return current;
  const next = { ...current };
  delete next[id];
  return next;
}

export interface CopyCredentialPasswordOptions {
  cachedPassword: string | undefined;
  reveal: () => Promise<string>;
  writeText: (value: string) => Promise<void>;
  isMounted: () => boolean;
}

export async function copyCredentialPassword(
  options: CopyCredentialPasswordOptions,
): Promise<boolean> {
  const password =
    options.cachedPassword !== undefined
      ? options.cachedPassword
      : await options.reveal();
  if (!options.isMounted()) return false;
  await options.writeText(password);
  return true;
}
