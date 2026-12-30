import { useEffect } from "react";
import {
  SentinelView,
  type SentinelPolicyPrefill,
} from "../../views/sentinel-view";
import { PermissionDetailPage } from "./permissions-detail-page";

export function PermissionsPolicyEditorPage({
  title,
  prefill = null,
  onClose,
  testId = "permissions-policy-editor",
  backTestId = "permissions-editor-back",
}: {
  title: string;
  prefill?: SentinelPolicyPrefill | null;
  onClose: () => void;
  testId?: string;
  backTestId?: string;
}) {
  useEffect(() => {
    if (!prefill) return;
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLInputElement>(
          `[data-testid="${testId}"] [data-testid="policy-name-input"]`,
        )
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [prefill, testId]);

  return (
    <PermissionDetailPage
      title={title}
      notice={null}
      onBack={onClose}
      testId={testId}
      backTestId={backTestId}
    >
      <SentinelView prefill={prefill} embedded />
    </PermissionDetailPage>
  );
}
