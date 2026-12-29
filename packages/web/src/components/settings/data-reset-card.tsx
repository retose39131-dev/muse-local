import type { ReactNode } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { DataControlsBusyKind } from "../../hooks/use-data-controls";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SectionCard } from "../ui/card";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface DataResetCardProps {
  busy: DataControlsBusyKind;
  resetConfirmation: string;
  resetConfirmed: boolean;
  sandboxResetOpen: boolean;
  sandboxResetContent?: ReactNode;
  onResetConfirmationChange: (value: string) => void;
  onResetMuse: () => void;
  onToggleSandboxReset: () => void;
}

export function DataResetCard({
  busy,
  resetConfirmation,
  resetConfirmed,
  sandboxResetOpen,
  sandboxResetContent,
  onResetConfirmationChange,
  onResetMuse,
  onToggleSandboxReset,
}: DataResetCardProps) {
  const { t } = useI18n();
  return (
    <div data-testid="data-reset-card">
      <SectionCard
        title={t("Reset Muse")}
        description={t(
          "Permanently wipe Owner Threads, messages, Memory, Goals, ideas, Feed, routines, Artifacts and System Files, then reset the Sandbox workspace. Owner login, the Vault master key, provider keys, Connector/MCP config, policies and notification settings are preserved.",
        )}
        icon={<RotateCcw className="size-[18px]" />}
        action={
          <Badge tone="danger" framed>
            {t("Danger zone")}
          </Badge>
        }
      >
        <FieldGroup className="gap-3 px-2.5 pb-2.5">
          <Field disabled={busy !== null}>
            <FieldLabel htmlFor="data-reset-confirmation" className="sr-only">
              {t("Type RESET to confirm")}
            </FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="data-reset-confirmation"
                data-testid="data-reset-confirmation"
                aria-label={t("Type RESET to confirm")}
                value={resetConfirmation}
                disabled={busy !== null}
                onChange={(event) => onResetConfirmationChange(event.target.value)}
                placeholder={t("Type RESET")}
                className="h-9 max-w-[220px]"
              />
              <Button
                type="button"
                variant="danger"
                size="sm"
                data-testid="data-reset-submit"
                aria-busy={busy === "reset"}
                disabled={busy !== null || !resetConfirmed}
                onClick={onResetMuse}
              >
                {busy === "reset" ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Trash2 data-icon="inline-start" />
                )}
                {busy === "reset" ? t("Resetting…") : t("Reset Muse")}
              </Button>
              <span className="text-footnote text-text-tertiary">
                {t("This action cannot be undone.")}
              </span>
            </div>
          </Field>
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="sandbox-reset-toggle"
              aria-expanded={sandboxResetOpen}
              onClick={onToggleSandboxReset}
            >
              {t("Sandbox workspace reset only")}
            </Button>
          </div>
          {sandboxResetOpen ? sandboxResetContent : null}
        </FieldGroup>
      </SectionCard>
    </div>
  );
}
