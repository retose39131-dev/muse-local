import { useState } from "react";
import {
  ChevronRight,
  CircleHelp,
  Copy,
  ExternalLink,
  Globe2,
  Monitor,
  ScrollText,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import type { OwnerSessionDto } from "@muse/shared";
import { useOwnerSessions } from "../../hooks/use-owner-sessions";
import { useUsage } from "../../hooks/use-usage";
import { useHelpDiagnostics } from "../../hooks/use-help-diagnostics";
import { localeCode, useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ModalDialog } from "../ui/modal-dialog";
import { Progress } from "../ui/progress";
import { SectionCard } from "../ui/card";
import { SettingRow, SettingsGroup } from "../common/setting-row";

const PROJECT_REPO_URL = "https://github.com/muse-local/muse-local";
const PROJECT_DOCS_URL = `${PROJECT_REPO_URL}#readme`;
const PROJECT_ISSUES_URL = `${PROJECT_REPO_URL}/issues`;

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

function formatSessionTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function shortBrowserLabel(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  const platform = /Android/.test(userAgent)
    ? "Android"
    : /iPhone|iPad|iPod/.test(userAgent)
      ? "iOS"
      : /Mac OS X|Macintosh/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  if (!browser) return userAgent.trim();
  return platform ? `${browser} · ${platform}` : browser;
}

function deviceLabel(session: OwnerSessionDto, t: (key: string) => string): string {
  if (session.userAgent?.trim()) return shortBrowserLabel(session.userAgent.trim());
  return session.current ? t("This browser") : t("Other signed-in device");
}

export function DevicesPanel() {
  const { t } = useI18n();
  const { sessions, loading, busyId, notice, revoke } = useOwnerSessions();
  return (
    <div data-testid="settings-devices-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t("Devices currently signed in to this self-hosted Muse Local instance.")}
      </p>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="sessions-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <SettingsGroup label={t("Phones and computers")} testId="owner-sessions-list">
        {loading ? (
          <p className="px-3 py-4 text-subheadline text-text-secondary">{t("Loading sessions…")}</p>
        ) : sessions.length === 0 ? (
          <p className="px-3 py-4 text-subheadline text-text-secondary">
            {t("No active sessions.")}
          </p>
        ) : (
          sessions.map((session) => (
            <div
              key={session.id}
              data-testid="session-row"
              data-current={session.current ? "true" : "false"}
              className="flex min-h-[54px] w-full items-center gap-3 rounded-12 px-3 py-2"
            >
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-primary text-text-secondary">
                <Monitor className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-body-muse text-text-primary">
                    {deviceLabel(session, t)}
                  </span>
                  {session.current ? <Badge tone="accent">{t("Current device")}</Badge> : null}
                </span>
                <span className="mt-0.5 block text-subheadline text-text-secondary">
                  {t("Signed in {created} · Last seen {seen}", {
                    created: formatSessionTime(session.createdAt),
                    seen: formatSessionTime(session.lastSeenAt),
                  })}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="session-revoke"
                disabled={busyId !== null}
                onClick={() => void revoke(session)}
              >
                {busyId === session.id ? t("Revoking…") : t("Revoke")}
              </Button>
            </div>
          ))
        )}
      </SettingsGroup>
    </div>
  );
}

export function WalletPanel({ onOpenUsage }: { onOpenUsage: () => void }) {
  const { t } = useI18n();
  const { overview, loading, notice } = useUsage();
  const monthPercent = Math.max(0, Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)));
  return (
    <div data-testid="settings-wallet-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t(
          "Muse Local runs entirely on your own infrastructure. Payment methods are not required.",
        )}
      </p>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="wallet-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <SectionCard
        title={t("Payment methods")}
        description={t("Self-hosted instance · no purchases or payment methods")}
        icon={<Wallet className="size-[18px]" />}
        action={
          <Button type="button" size="sm" data-testid="wallet-open-usage" onClick={onOpenUsage}>
            {t("Open usage & budget")}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 px-2.5 pb-2.5">
          {loading || !overview ? (
            <p className="text-subheadline text-text-secondary">
              {t("Loading usage and budgets…")}
            </p>
          ) : (
            <>
              <div data-testid="wallet-month-spend" className="rounded-12 bg-fill-primary p-3">
                <div className="flex items-center gap-2">
                  <span className="text-body-emphasized text-text-primary">
                    {t("Monthly usage")}
                  </span>
                  <Badge tone={overview.month.exceeded ? "warning" : "success"}>
                    {overview.month.exceeded ? t("Budget exceeded") : t("Within budget")}
                  </Badge>
                  <span className="ml-auto font-mono text-footnote text-text-secondary">
                    {formatUsd(overview.month.costUsd)} / {formatUsd(overview.month.limitUsd)}
                  </span>
                </div>
                <Progress
                  value={monthPercent}
                  label={t("Monthly usage")}
                  tone={overview.month.exceeded ? "warning" : "default"}
                  className="mt-2"
                />
                <p className="mt-1.5 text-footnote text-text-tertiary">
                  {t("Daily spend {spent} of {limit}", {
                    spent: formatUsd(overview.today.costUsd),
                    limit: formatUsd(overview.today.limitUsd),
                  })}
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">{t("Purchase history")}</p>
                  <p className="text-footnote-medium text-text-primary">{t("No purchases")}</p>
                </div>
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">{t("Pre-approved purchases")}</p>
                  <p className="text-footnote-medium text-text-primary">{t("None")}</p>
                </div>
                <div className="rounded-12 bg-fill-primary px-3 py-2">
                  <p className="text-caption-1 text-text-tertiary">{t("Total calls")}</p>
                  <p className="font-mono text-footnote-medium text-text-primary">
                    {overview.totals.calls}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

function InfoModal({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onClose}
      testId="settings-info-modal"
      panelClassName="max-h-[min(620px,90vh)] overflow-y-auto p-6"
    >
      <h2 className="text-title-3-emphasized text-text-primary">{title}</h2>
      <div className="mt-3 flex flex-col gap-3 text-subheadline leading-6 text-text-secondary">
        {children}
      </div>
      <div className="mt-4 flex justify-end">
        <Button type="button" size="sm" onClick={onClose}>
          {closeLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}

export function HelpPanel() {
  const { t } = useI18n();
  const { overview, copyDiagnostics, notice } = useHelpDiagnostics();
  const [architectureOpen, setArchitectureOpen] = useState(false);
  return (
    <div data-testid="settings-help-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t("Resources for running and troubleshooting your self-hosted Muse Local instance.")}
      </p>
      {notice ? (
        <AlertBanner tone="ok" testId="help-notice">
          {notice}
        </AlertBanner>
      ) : null}
      <SettingsGroup label={t("Help & support")}>
        <SettingRow
          testId="help-copy-diagnostics"
          label={t("Copy system diagnostics")}
          description={`${t(
            "Copy version, Sandbox, Vault and browser diagnostics as JSON.",
          )}${overview ? ` · v${overview.version}` : ""}`}
          icon={<Copy className="size-4 text-text-secondary" />}
          control={<ChevronRight className="size-4 text-text-tertiary" />}
          onClick={() => void copyDiagnostics()}
        />
        <SettingRow
          testId="help-security-architecture"
          label={t("Local security architecture & privacy")}
          description={t(
            "How Control Plane, Sandbox, Sentinel and the Vault isolate your data and secrets.",
          )}
          icon={<ShieldCheck className="size-4 text-text-secondary" />}
          control={<ChevronRight className="size-4 text-text-tertiary" />}
          onClick={() => setArchitectureOpen(true)}
        />
        <SettingRow
          testId="help-docs-link"
          label={t("Muse Help Center")}
          description={t("Deployment and architecture documentation")}
          icon={<CircleHelp className="size-4 text-text-secondary" />}
          control={<ExternalLink className="size-4 text-text-tertiary" />}
          href={PROJECT_DOCS_URL}
          external
        />
        <SettingRow
          testId="help-feedback"
          label={t("Send feedback")}
          description={t("Copy diagnostics to share when reporting an issue")}
          icon={<Copy className="size-4 text-text-secondary" />}
          control={<ChevronRight className="size-4 text-text-tertiary" />}
          onClick={() => void copyDiagnostics()}
        />
        <SettingRow
          testId="help-report-issue"
          label={t("Report an issue")}
          description={t("Open the project issue tracker")}
          icon={<Globe2 className="size-4 text-text-secondary" />}
          control={<ExternalLink className="size-4 text-text-tertiary" />}
          href={PROJECT_ISSUES_URL}
          external
        />
      </SettingsGroup>
      {architectureOpen ? (
        <InfoModal
          title={t("Local security architecture & privacy")}
          closeLabel={t("Close")}
          onClose={() => setArchitectureOpen(false)}
        >
          <p>
            {t(
              "Control Plane stays outside the Sandbox and owns SQLite, the orchestration loop, Memory, Vault and Sentinel. The Sandbox only receives scoped execution primitives and harmless stand-in tokens.",
            )}
          </p>
          <p>
            {t(
              "Every outbound request and Connector action passes through Sentinel, which evaluates Owner Policy rules, records an audit log and asks for Approval when needed.",
            )}
          </p>
          <p>
            {t(
              "Provider keys, OAuth tokens and website credentials are encrypted with AES-256-GCM in the Vault using the host master key. They are never written to the database in plaintext.",
            )}
          </p>
        </InfoModal>
      ) : null}
    </div>
  );
}

type LegalDocId = "muse-privacy" | "muse-supplement" | "terms" | "privacy";

interface LegalDoc {
  id: LegalDocId;
  label: string;
  paragraphs: string[];
}

export function LegalPanel() {
  const { t } = useI18n();
  const [active, setActive] = useState<LegalDoc | null>(null);
  const docs: LegalDoc[] = [
    {
      id: "muse-privacy",
      label: t("Muse Privacy Policy"),
      paragraphs: [
        t(
          "Muse Local stores your data on the machine you operate. Chats, Memory, System Files, Feed, Goals and ideas remain in your local SQLite database.",
        ),
        t(
          "Cloud model providers process prompts sent through the model routes you configure. Review their privacy policies before adding provider keys.",
        ),
      ],
    },
    {
      id: "muse-supplement",
      label: t("Muse Supplemental Terms"),
      paragraphs: [
        t(
          "Muse Local is self-hosted software. The Owner is responsible for backups, master key custody, exposed network ports and third-party credentials.",
        ),
      ],
    },
    {
      id: "terms",
      label: t("Terms of Service"),
      paragraphs: [
        t(
          "Muse Local is provided as self-hosted software without a hosted service agreement. AI replies may be inaccurate and should be reviewed before acting on them.",
        ),
      ],
    },
    {
      id: "privacy",
      label: t("Privacy Policy"),
      paragraphs: [
        t(
          "No telemetry is collected by the Control Plane. Secrets live in the encrypted Vault and full data exports deliberately exclude passwords and tokens.",
        ),
      ],
    },
  ];
  return (
    <div data-testid="settings-legal-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t(
          "Replies are generated by AI and may be inaccurate or inappropriate. Muse Local is self-hosted on your own infrastructure.",
        )}
      </p>
      <SettingsGroup label={t("Legal")}>
        {docs.map((doc) => (
          <SettingRow
            key={doc.id}
            testId={`legal-row-${doc.id}`}
            label={doc.label}
            description={t("Read the local policy")}
            icon={<ScrollText className="size-4 text-text-secondary" />}
            control={<ChevronRight className="size-4 text-text-tertiary" />}
            onClick={() => setActive(doc)}
          />
        ))}
        <SettingRow
          testId="legal-docs-link"
          label={t("Open-source licenses & deployment docs")}
          description={t("Open repository documentation")}
          icon={<Globe2 className="size-4 text-text-secondary" />}
          control={<ExternalLink className="size-4 text-text-tertiary" />}
          href={PROJECT_DOCS_URL}
          external
        />
      </SettingsGroup>
      {active ? (
        <InfoModal title={active.label} closeLabel={t("Close")} onClose={() => setActive(null)}>
          {active.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </InfoModal>
      ) : null}
    </div>
  );
}
