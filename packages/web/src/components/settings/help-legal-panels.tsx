import { useState, type ReactNode } from "react";
import { Bug } from "lucide-react";
import { useHelpDiagnostics } from "../../hooks/use-help-diagnostics";
import { useI18n, type Translate } from "../../lib/i18n";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";

export const PROJECT_REPO_URL = "https://github.com/muse-local/muse-local";
export const PROJECT_DOCS_URL = `${PROJECT_REPO_URL}#readme`;
export const PROJECT_ISSUES_URL = `${PROJECT_REPO_URL}/issues`;

export interface InfoModalProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

/** Reusable modal wrapper for architecture and legal policy text. */
export function InfoModal({
  title,
  closeLabel,
  onClose,
  children,
}: InfoModalProps) {
  return (
    <ModalDialog
      title={title}
      size="md"
      onClose={onClose}
      testId="settings-info-modal"
      panelClassName="max-h-[min(620px,90vh)] overflow-y-auto p-6"
    >
      <DialogHeader
        title={title}
        closeLabel={closeLabel}
        onClose={onClose}
      />
      <div className="mt-3 flex flex-col gap-3 text-subheadline leading-6 text-text-secondary">
        {children}
      </div>
    </ModalDialog>
  );
}

export type LegalDocId =
  | "muse-privacy"
  | "muse-supplement"
  | "terms"
  | "privacy";

export interface LegalDoc {
  id: LegalDocId;
  label: string;
  paragraphs: string[];
}

export function buildLegalDocs(t: Translate): LegalDoc[] {
  return [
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
}

/** Displays help, diagnostics export, and security architecture overview. */
export function HelpPanel() {
  const { t } = useI18n();
  const { overview, copyDiagnostics, copyFeedbackTemplate, notice } =
    useHelpDiagnostics();
  const [architectureOpen, setArchitectureOpen] = useState(false);
  return (
    <div data-testid="settings-help-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-secondary">
        {t(
          "Resources for running and troubleshooting your self-hosted Muse Local instance.",
        )}
      </p>
      {notice ? (
        <AlertBanner tone={notice.kind} testId="help-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      <SettingsGroup divided>
        <SettingRow
          testId="help-docs-link"
          label={t("Muse Help Center")}
          disclosure="external"
          href={PROJECT_DOCS_URL}
          external
        />
        <SettingRow
          testId="help-feedback"
          label={t("Send feedback")}
          disclosure="chevron"
          onClick={() => void copyFeedbackTemplate()}
        />
      </SettingsGroup>

      <SettingsGroup>
        <SettingRow
          testId="help-report-issue"
          label={t("Report an issue")}
          control={<Bug className="size-4 text-text-primary" aria-hidden="true" />}
          href={PROJECT_ISSUES_URL}
          external
        />
      </SettingsGroup>

      <SettingsGroup label={t("Self-hosted instance")} divided>
        <SettingRow
          testId="help-copy-diagnostics"
          label={t("Copy system diagnostics")}
          disclosure="chevron"
          control={
            overview ? (
              <span className="text-subheadline text-text-secondary">
                v{overview.version}
              </span>
            ) : undefined
          }
          onClick={() => void copyDiagnostics()}
        />
        <SettingRow
          testId="help-security-architecture"
          label={t("Local security architecture & privacy")}
          disclosure="chevron"
          onClick={() => setArchitectureOpen(true)}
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
              "Every outbound request and Connector action passes through Sentinel, which evaluates Owner Policies, records an audit log and asks for Approval when needed.",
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

/** Displays local legal policies and license documentation links. */
export function LegalPanel() {
  const { t } = useI18n();
  const [active, setActive] = useState<LegalDoc | null>(null);
  const [disclaimerOpen, setDisclaimerOpen] = useState(false);
  const docs = buildLegalDocs(t);
  return (
    <div data-testid="settings-legal-panel" className="flex flex-col gap-5">
      <p className="text-subheadline text-text-primary">
        {t(
          "Replies are generated by AI and may be inaccurate or inappropriate. Muse Local is self-hosted on your own infrastructure.",
        )}
        <button
          type="button"
          data-testid="legal-learn-more"
          onClick={() => setDisclaimerOpen(true)}
          className="ml-1 text-accent hover:underline"
        >
          {t("Learn more")}
        </button>
      </p>

      <SettingsGroup divided>
        {docs.map((doc) => (
          <SettingRow
            key={doc.id}
            testId={`legal-row-${doc.id}`}
            label={doc.label}
            disclosure="external"
            onClick={() => setActive(doc)}
          />
        ))}
        <SettingRow
          testId="legal-docs-link"
          label={t("Open-source licenses & deployment docs")}
          disclosure="external"
          href={PROJECT_DOCS_URL}
          external
        />
      </SettingsGroup>

      {disclaimerOpen ? (
        <InfoModal
          title={t("Legal")}
          closeLabel={t("Close")}
          onClose={() => setDisclaimerOpen(false)}
        >
          <p>
            {t(
              "Muse Local is provided as self-hosted software without a hosted service agreement. AI replies may be inaccurate and should be reviewed before acting on them.",
            )}
          </p>
          <p>
            {t(
              "No telemetry is collected by the Control Plane. Secrets live in the encrypted Vault and full data exports deliberately exclude passwords and tokens.",
            )}
          </p>
        </InfoModal>
      ) : null}

      {active ? (
        <InfoModal
          title={active.label}
          closeLabel={t("Close")}
          onClose={() => setActive(null)}
        >
          {active.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </InfoModal>
      ) : null}
    </div>
  );
}
