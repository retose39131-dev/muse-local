import { useEffect, useRef, type RefObject } from "react";
import {
  EMPTY_POLICY_FORM,
  policyToForm,
  type PolicyFormState,
  type useSentinel,
} from "./use-sentinel";

export interface SentinelPolicyPrefill {
  nonce: number;
  mode: "edit" | "new";
  policyId?: string;
  draft?: Partial<PolicyFormState>;
}

type SentinelPrefillTarget = Pick<
  ReturnType<typeof useSentinel>,
  "policies" | "setEditingId" | "setForm" | "setNotice"
>;

export function focusSentinelPolicyForm(
  formRef: RefObject<HTMLFormElement | null>,
): void {
  formRef.current?.scrollIntoView?.({
    behavior: "smooth",
    block: "start",
  });
  formRef.current
    ?.querySelector<HTMLInputElement>('[data-testid="policy-name-input"]')
    ?.focus();
}

export function useSentinelPolicyPrefill(
  prefill: SentinelPolicyPrefill | null | undefined,
  sentinel: SentinelPrefillTarget,
  formRef: RefObject<HTMLFormElement | null>,
): void {
  const appliedPrefillRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefill || appliedPrefillRef.current === prefill.nonce) return;
    if (prefill.mode === "edit") {
      if (!prefill.policyId) return;
      const policy = sentinel.policies.find(
        (item) => item.id === prefill.policyId,
      );
      if (!policy) return;
      sentinel.setEditingId(policy.id);
      sentinel.setForm(policyToForm(policy));
      sentinel.setNotice(null);
      appliedPrefillRef.current = prefill.nonce;
      focusSentinelPolicyForm(formRef);
      return;
    }
    sentinel.setEditingId(null);
    sentinel.setForm({ ...EMPTY_POLICY_FORM, ...prefill.draft });
    sentinel.setNotice(null);
    appliedPrefillRef.current = prefill.nonce;
    focusSentinelPolicyForm(formRef);
  }, [
    prefill,
    sentinel.policies,
    sentinel.setEditingId,
    sentinel.setForm,
    sentinel.setNotice,
    formRef,
  ]);
}
