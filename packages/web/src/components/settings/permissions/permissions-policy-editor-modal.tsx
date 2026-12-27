import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { ModalDialog } from "../../ui/modal-dialog";
import {
  SentinelView,
  type SentinelPolicyPrefill,
} from "../../views/sentinel-view";

export function PermissionsPolicyEditorModal({
  title,
  prefill,
  onClose,
}: {
  title: string;
  prefill: SentinelPolicyPrefill;
  onClose: () => void;
}) {
  const { t } = useI18n();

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
    <ModalDialog
      title={title}
      size="xl"
      onClose={onClose}
      testId="permissions-policy-editor"
      panelClassName="muse-scrollbar flex max-h-[min(860px,90vh)] w-full flex-col overflow-y-auto rounded-32 p-0"
    >
      <div className="sticky top-0 flex flex-wrap items-center gap-2 border-b border-fill-divider bg-bg-primary px-5 py-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="permissions-editor-back"
          onClick={onClose}
        >
          <ArrowLeft data-icon="inline-start" />
          {t("Back")}
        </Button>
        <h3 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-text-primary">
          {title}
        </h3>
      </div>
      <SentinelView prefill={prefill} />
    </ModalDialog>
  );
}
