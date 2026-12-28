import type {
  AuditSource,
  SentinelActionKind,
  SentinelSimulateResponse,
  SentinelSimulateTaintMode,
} from "@muse/shared";
import type { SentinelSimulatorDraft } from "../../hooks/use-sentinel-simulator";
import { useI18n } from "../../lib/i18n";
import { sentinelReasonText } from "../../lib/sentinel-reason";
import { AlertBanner } from "../ui/alert-banner";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import {
  effectBadgeTone,
  sentinelEffectLabel,
} from "./sentinel-view-model";

function sourceLabel(source: AuditSource): string {
  switch (source) {
    case "rule":
      return "Policy rule";
    case "security":
      return "Security";
    case "default":
      return "Default";
  }
}

function sourceBadgeTone(source: AuditSource): BadgeTone {
  switch (source) {
    case "rule":
      return "accent";
    case "security":
      return "warning";
    case "default":
      return "neutral";
  }
}

export interface SentinelSimulatorPanelProps {
  draft: SentinelSimulatorDraft;
  busy: boolean;
  error: string | null;
  result: SentinelSimulateResponse | null;
  onDraftChange: (patch: Partial<SentinelSimulatorDraft>) => void;
  onSimulate: () => void;
  onReset: () => void;
}

export function SentinelSimulatorPanel({
  draft,
  busy,
  error,
  result,
  onDraftChange,
  onSimulate,
  onReset,
}: SentinelSimulatorPanelProps) {
  const { t, locale } = useI18n();
  return (
    <Card variant="glass" data-testid="sentinel-simulator-panel" className="mt-4">
      <CardHeader>
        <CardTitle>{t("Dry-run simulator")}</CardTitle>
        <CardDescription>
          {t(
            "Simulate how Sentinel would decide an action without writing audit logs or approvals.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSimulate();
          }}
        >
          <FieldGroup columns={2} className="gap-2.5">
            <FormField label={t("Action kind")} htmlFor="sentinel-simulate-kind">
              <Select
                id="sentinel-simulate-kind"
                data-testid="sentinel-simulate-kind"
                aria-label={t("Action kind")}
                variant="outline"
                value={draft.actionKind}
                onChange={(event) =>
                  onDraftChange({
                    actionKind: event.target.value as SentinelActionKind,
                  })
                }
              >
                <option value="http">{t("HTTP")}</option>
                <option value="connector">{t("Connector")}</option>
                <option value="tool">{t("Tool")}</option>
              </Select>
            </FormField>
            <FormField
              label={t("Taint context")}
              htmlFor="sentinel-simulate-taint"
            >
              <Select
                id="sentinel-simulate-taint"
                data-testid="sentinel-simulate-taint"
                aria-label={t("Taint context")}
                variant="outline"
                value={draft.taintMode}
                onChange={(event) =>
                  onDraftChange({
                    taintMode: event.target.value as SentinelSimulateTaintMode,
                  })
                }
              >
                <option value="none">{t("None")}</option>
                <option value="sensitive_data">{t("Sensitive data")}</option>
                <option value="prompt_injection">
                  {t("Prompt injection")}
                </option>
              </Select>
            </FormField>
            <FormField label={t("Target")} htmlFor="sentinel-simulate-target">
              <Input
                id="sentinel-simulate-target"
                data-testid="sentinel-simulate-target"
                aria-label={t("Target")}
                value={draft.target}
                onChange={(event) =>
                  onDraftChange({ target: event.target.value })
                }
                placeholder="example.com"
                className="h-9 rounded-xl font-mono text-[12px]"
              />
            </FormField>
            <FormField label={t("Method")} htmlFor="sentinel-simulate-method">
              <Input
                id="sentinel-simulate-method"
                data-testid="sentinel-simulate-method"
                aria-label={t("Method")}
                value={draft.method}
                onChange={(event) =>
                  onDraftChange({ method: event.target.value })
                }
                placeholder="GET"
                className="h-9 rounded-xl font-mono text-[12px]"
              />
            </FormField>
            <FormField label={t("Path")} htmlFor="sentinel-simulate-path">
              <Input
                id="sentinel-simulate-path"
                data-testid="sentinel-simulate-path"
                aria-label={t("Path")}
                value={draft.path}
                onChange={(event) =>
                  onDraftChange({ path: event.target.value })
                }
                placeholder="/"
                className="h-9 rounded-xl font-mono text-[12px]"
              />
            </FormField>
          </FieldGroup>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              data-testid="sentinel-simulate-submit"
              disabled={busy}
              className="h-8 rounded-lg"
            >
              {busy ? <Spinner data-icon="inline-start" /> : null}
              {t("Simulate")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="sentinel-simulate-reset"
              disabled={busy}
              className="h-8 rounded-lg"
              onClick={onReset}
            >
              {t("Reset")}
            </Button>
          </div>
        </form>
        {error ? (
          <AlertBanner
            tone="error"
            testId="sentinel-simulate-error"
            className="mt-3"
          >
            {error}
          </AlertBanner>
        ) : null}
        {result ? (
          <div
            data-testid="sentinel-simulate-result"
            className="mt-3 rounded-xl border border-fill-divider bg-fill-secondary-elevated p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={effectBadgeTone(result.decision.effect)}
                framed
                data-testid="sentinel-simulate-effect"
              >
                {t(sentinelEffectLabel(result.decision.effect))}
              </Badge>
              <Badge
                tone={sourceBadgeTone(result.decision.source)}
                framed
                data-testid="sentinel-simulate-source"
              >
                {t(sourceLabel(result.decision.source))}
              </Badge>
              {result.decision.policyName ? (
                <span className="text-[11.5px] text-text-secondary">
                  {t("Matched policy")}: {result.decision.policyName}
                </span>
              ) : null}
            </div>
            <p
              data-testid="sentinel-simulate-reason"
              className="mt-1.5 text-[11.5px] text-text-secondary"
            >
              {sentinelReasonText(result.decision, t, locale)}
            </p>
            <p className="mt-1.5 text-[10.5px] text-text-tertiary">
              {t(
                "Dry run only — no audit log entries or approvals are created.",
              )}
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
