import { useEffect } from "react";
import {
  SentinelView,
  type SentinelPolicyPrefill,
} from "../../views/sentinel-view";
import { PermissionDetailPage } from "./permissions-detail-page";

export function PermissionsPolicyEditorPage({
  title,
  prefill,
  onClose,
}: {
  title: string;
  prefill: SentinelPolicyPrefill;
  onClose: () => void;
}) {
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLInputElement>(
          '[data-testid="permissions-policy-editor"] [data-testid="policy-name-input"]',
        )
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <PermissionDetailPage
      title={title}
      notice={null}
      onBack={onClose}
      testId="permissions-policy-editor"
      backTestId="permissions-editor-back"
    >
      <SentinelView prefill={prefill} embedded />
    </PermissionDetailPage>
  );
}
