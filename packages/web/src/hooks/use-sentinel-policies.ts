import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import type { PolicyDto, PolicyEffect } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, type Translate } from "../lib/i18n";

export interface SentinelNotice {
  kind: "ok" | "error";
  text: string;
}

export interface PolicyFormState {
  name: string;
  effect: PolicyEffect;
  target: string;
  connector: string;
  action: string;
  host: string;
  method: string;
  path: string;
  description: string;
  enabled: boolean;
}

export const EMPTY_POLICY_FORM: PolicyFormState = {
  name: "",
  effect: "ask",
  target: "",
  connector: "",
  action: "",
  host: "",
  method: "",
  path: "",
  description: "",
  enabled: true,
};

export function policyToForm(policy: PolicyDto): PolicyFormState {
  return {
    name: policy.name,
    effect: policy.effect,
    target: policy.target ?? "",
    connector: policy.connector ?? "",
    action: policy.action ?? "",
    host: policy.host ?? "",
    method: policy.method ?? "",
    path: policy.path ?? "",
    description: policy.description ?? "",
    enabled: policy.enabled,
  };
}

export function buildPolicyPayload(form: PolicyFormState) {
  return {
    name: form.name.trim(),
    effect: form.effect,
    target: form.target.trim() || null,
    connector: form.connector.trim() || null,
    action: form.action.trim() || null,
    host: form.host.trim() || null,
    method: form.method.trim() || null,
    path: form.path.trim() || null,
    description: form.description.trim() || null,
    enabled: form.enabled,
  };
}

export function reorderPolicyList(
  policies: PolicyDto[],
  index: number,
  direction: -1 | 1,
): PolicyDto[] | null {
  const target = index + direction;
  if (target < 0 || target >= policies.length) return null;
  const next = [...policies];
  const moved = next[index];
  const swapped = next[target];
  if (!moved || !swapped) return null;
  next[index] = swapped;
  next[target] = moved;
  return next;
}

export interface UseSentinelPoliciesOptions {
  mountedRef: RefObject<boolean>;
  setNotice: Dispatch<SetStateAction<SentinelNotice | null>>;
  t: Translate;
}

export function useSentinelPolicies({
  mountedRef,
  setNotice,
  t,
}: UseSentinelPoliciesOptions) {
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [form, setForm] = useState<PolicyFormState>(EMPTY_POLICY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const policySeqRef = useRef(0);

  useEffect(() => {
    return () => {
      policySeqRef.current += 1;
    };
  }, []);

  const beginPolicyRequest = useCallback(() => ++policySeqRef.current, []);

  const applyInitialPolicies = useCallback(
    (seq: number, nextPolicies: PolicyDto[]) => {
      if (seq !== policySeqRef.current) return;
      setPolicies(nextPolicies);
    },
    [],
  );

  const loadPolicies = useCallback(async () => {
    const requestId = ++policySeqRef.current;
    try {
      const result = await api.sentinelPolicies();
      if (!mountedRef.current || requestId !== policySeqRef.current) return;
      setPolicies(result.policies);
    } catch (error) {
      if (!mountedRef.current || requestId !== policySeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    }
  }, [mountedRef, setNotice]);

  const resetForm = useCallback(() => {
    setForm(EMPTY_POLICY_FORM);
    setEditingId(null);
  }, []);

  const runBusy = useCallback(
    async (task: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        await task();
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [mountedRef, setNotice],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      await runBusy(async () => {
        const payload = buildPolicyPayload(form);
        if (editingId) {
          const result = await api.updatePolicy(editingId, payload);
          if (!mountedRef.current) return;
          policySeqRef.current += 1;
          setPolicies((current) =>
            current.map((policy) =>
              policy.id === editingId ? result.policy : policy,
            ),
          );
          setNotice({
            kind: "ok",
            text: t('Policy "{name}" updated.', { name: result.policy.name }),
          });
        } else {
          const result = await api.createPolicy(payload);
          if (!mountedRef.current) return;
          policySeqRef.current += 1;
          setPolicies((current) => [...current, result.policy]);
          setNotice({
            kind: "ok",
            text: t('Policy "{name}" created.', { name: result.policy.name }),
          });
        }
        resetForm();
        await loadPolicies();
      });
    },
    [editingId, form, loadPolicies, mountedRef, resetForm, runBusy, setNotice, t],
  );

  const handleDelete = useCallback(
    async (policy: PolicyDto) => {
      await runBusy(async () => {
        await api.deletePolicy(policy.id);
        if (!mountedRef.current) return;
        policySeqRef.current += 1;
        setPolicies((current) => current.filter((item) => item.id !== policy.id));
        if (editingId === policy.id) resetForm();
        setNotice({
          kind: "ok",
          text: t('Policy "{name}" deleted.', { name: policy.name }),
        });
      });
    },
    [editingId, mountedRef, resetForm, runBusy, setNotice, t],
  );

  const handleMove = useCallback(
    async (index: number, direction: -1 | 1) => {
      const next = reorderPolicyList(policies, index, direction);
      if (!next) return;
      await runBusy(async () => {
        const result = await api.reorderPolicies(next.map((policy) => policy.id));
        if (!mountedRef.current) return;
        policySeqRef.current += 1;
        setPolicies(result.policies);
        setNotice({ kind: "ok", text: t("Policy order updated.") });
      });
    },
    [mountedRef, policies, runBusy, setNotice, t],
  );

  const handleToggleEnabled = useCallback(
    async (policy: PolicyDto) => {
      await runBusy(async () => {
        const result = await api.updatePolicy(policy.id, {
          enabled: !policy.enabled,
        });
        if (!mountedRef.current) return;
        policySeqRef.current += 1;
        setPolicies((current) =>
          current.map((item) => (item.id === policy.id ? result.policy : item)),
        );
      });
    },
    [mountedRef, runBusy],
  );

  return {
    policies,
    setPolicies,
    beginPolicyRequest,
    applyInitialPolicies,
    form,
    setForm,
    editingId,
    setEditingId,
    busy,
    loadPolicies,
    resetForm,
    handleSubmit,
    handleDelete,
    handleMove,
    handleToggleEnabled,
  };
}
